'use client';

import { useEffect, useRef, useState } from 'react';
import { checkDisk, loadChunks, purgeOldChunks, removeChunk, saveChunk, type Chunk } from '../../lib/audio-queue';
import { INTRO, JOB_INTRO, JOB_STAGES, sentenceCount, STAGES, TURN_SECONDS, type CandidateState } from '../../lib/shared';

type Clip = 'intro' | 'meeting' | 'question';
type Mic = { stream: MediaStream; context: AudioContext; source: MediaStreamAudioSourceNode; analyser: AnalyserNode };
type Capture = { node: AudioWorkletNode; silence: GainNode; stop?: () => void };

const errors: Record<string, string> = {
  convite_indisponivel: 'Este convite está indisponível ou já foi iniciado em outro navegador.',
  convite_expirado: 'Este convite expirou. Peça um novo link ao responsável pela entrevista.',
  sintese: 'O áudio está temporariamente indisponível. Tente carregar novamente.',
  servico_voz_indisponivel: 'O serviço de voz está indisponível. Se o problema persistir, fale com o responsável pela entrevista.',
  duas_frases: 'Use até duas frases em inglês.',
  microfone: 'Ative a permissão do microfone e tente novamente.',
  armazenamento: 'O navegador restringiu o salvamento local. A gravação ainda pode ser enviada enquanto a conexão estiver disponível.',
  reproduzir: 'Toque novamente para continuar o áudio.',
  conexao: 'A conexão caiu. O navegador tentará enviar o que foi capturado assim que ela voltar.',
};
const friendly = (error: unknown) => errors[error instanceof Error ? error.message : ''] || 'Não foi possível concluir esta ação. Tente novamente.';
const clips = (stage: number): Clip[] => stage === 1 ? ['intro', 'meeting', 'question'] : ['question'];

export function Interview() {
  const [invite, setInvite] = useState('');
  const [state, setState] = useState<CandidateState>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [micReady, setMicReady] = useState(false);
  const [micTested, setMicTested] = useState(false);
  const [level, setLevel] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [waitingToBegin, setWaitingToBegin] = useState(false);
  const [recording, setRecording] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [currentTime, setCurrentTime] = useState(Date.now());
  const [draft, setDraft] = useState('');
  const [online, setOnline] = useState(true);
  const onlineRef = useRef(true);
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);
  const offset = useRef(0);
  const snapshot = useRef<CandidateState>(undefined);
  const microphone = useRef<Mic>(null);
  const capture = useRef<Capture>(null);
  const pendingCaptures = useRef(new Set<Promise<unknown>>());
  const chunkMemory = useRef(new Map<string, Chunk>());
  const sending = useRef<Promise<void> | null>(null);
  const playback = useRef<{ stage: number; position: number; urls: Partial<Record<Clip, string>> }>({ stage: 0, position: 0, urls: {} });
  const textRef = useRef({ text: '', revision: 0 });
  const finishLock = useRef(false);
  const disconnectionStage = useRef<number>(undefined);
  const activeStage = state?.status === 'active' ? state.stage : undefined;
  const stage = activeStage ?? 0;
  const isOral = !!stage && stage !== 2;
  const seconds = state?.deadline ? Math.max(0, Math.ceil((state.deadline - currentTime) / 1000)) : null;
  const waiting = !!state?.processing || finishing;

  useEffect(() => { onlineRef.current = online; }, [online]);

  async function request(key: string, action: string, fields: Record<string, unknown> = {}) {
    const response = await fetch('/api/interview', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invite: key, action, ...fields }), signal: AbortSignal.timeout(action === 'claim' ? 60000 : 28000),
    });
    setOnline(true);
    if (!response.ok) throw new Error((await response.json()).error);
    return response;
  }

  function scope(id: string, turn: number) { return id + ':' + turn; }

  function sync(next: CandidateState) {
    offset.current = next.now - Date.now();
    setCurrentTime(next.now);
    if (snapshot.current?.stage !== next.stage || snapshot.current?.id !== next.id) {
      const stored = next.id && next.stage === 2 ? readDraft(next.id) : undefined;
      const server = { text: next.draft || '', revision: next.revision || 0 };
      textRef.current = stored && stored.revision > server.revision ? stored : server;
      setDraft(textRef.current.text);
      setFinishing(false);
      setWaitingToBegin(false);
      setMessage('');
    }
    if (next.processing || next.status !== 'active') setFinishing(false);
    if (next.status === 'completed' || next.status === 'failed') releaseMic();
    snapshot.current = next;
    setState(next);
  }

  function readDraft(id: string) {
    try {
      const raw = localStorage.getItem('sphinx-draft:' + id);
      return raw ? JSON.parse(raw) as { text: string; revision: number } : undefined;
    } catch { return undefined; }
  }

  function clearDraft(id: string) {
    try { localStorage.removeItem('sphinx-draft:' + id); } catch {}
  }

  async function refresh(key = invite) {
    const response = await request(key, 'state');
    sync(await response.json());
  }

  useEffect(() => {
    const key = location.hash.slice(1);
    if (!/^[A-Za-z0-9_-]{43}$/.test(key)) { setMessage('Abra o link completo do seu convite para continuar.'); return; }
    setInvite(key);
    setOnline(navigator.onLine);
    void refresh(key).catch(error => setMessage(friendly(error)));
    void purgeOldChunks().catch(() => {});
    const timer = window.setInterval(() => setCurrentTime(Date.now() + offset.current), 200);
    const checkConnection = async () => {
      try {
        const result = await fetch('/api/health', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
        if (result.ok) setOnline(true);
      } catch {
        // The next check will retry while the device is disconnected.
      }
    };
    const network = () => {
      if (!navigator.onLine) {
        disconnectionStage.current = snapshot.current?.stage;
        setOnline(false);
      }
      void checkConnection();
    };
    const retry = window.setInterval(() => {
      if (!navigator.onLine || !onlineRef.current) void checkConnection();
    }, 5000);
    window.addEventListener('online', network);
    window.addEventListener('offline', network);
    void checkConnection();
    return () => {
      clearInterval(timer);
      clearInterval(retry);
      window.removeEventListener('online', network);
      window.removeEventListener('offline', network);
      for (const url of Object.values(playback.current.urls)) URL.revokeObjectURL(url);
      releaseMic();
    };
    // The fragment identifies this visit. All polling uses that same key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function issue(code: string, turn = snapshot.current?.stage) {
    if (invite && turn) void request(invite, 'issue', { stage: turn, issue: code }).catch(() => {});
  }

  useEffect(() => {
    const interrupted = disconnectionStage.current;
    if (online && invite && interrupted) {
      disconnectionStage.current = undefined;
      issue('conexao', interrupted);
    }
  }, [online, invite]);

  function releaseMic() {
    const current = microphone.current;
    if (!current) return;
    microphone.current = null;
    current.stream.getTracks().forEach(track => track.stop());
    void current.context.close().catch(() => {});
    setMicReady(false);
  }

  async function prepareMic() {
    const current = microphone.current;
    if (current && current.stream.getAudioTracks().some(track => track.readyState === 'live')) {
      await current.context.resume();
      return current;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext) throw new Error('microfone');
    releaseMic();
    const context = new AudioContext({ latencyHint: 'interactive' });
    let stream: MediaStream | undefined;
    try {
      await context.resume();
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
      await context.audioWorklet.addModule('/capture.js');
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      const mic = { stream, context, source, analyser };
      for (const track of stream.getAudioTracks()) track.addEventListener('ended', () => {
        if (microphone.current !== mic) return;
        void stopCapture();
        releaseMic();
        setMessage(errors.microfone);
        issue('microfone');
      }, { once: true });
      microphone.current = mic;
      setMicReady(true);
      return mic;
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      void context.close().catch(() => {});
      throw new Error('microfone');
    }
  }

  async function testMic() {
    setBusy(true);
    setMessage('');
    try {
      await prepareMic();
      void checkDisk('test').catch(() => setMessage(errors.armazenamento));
    } catch (error) {
      setMessage(friendly(error));
      issue('microfone');
    } finally { setBusy(false); }
  }

  useEffect(() => {
    if (state?.status !== 'pending' || !micReady) return;
    const analyser = microphone.current?.analyser;
    if (!analyser) return;
    const samples = new Float32Array(analyser.fftSize);
    const timer = window.setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const volume = Math.min(100, Math.round(Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length) * 450));
      setLevel(volume);
      if (volume > 5) setMicTested(true);
    }, 100);
    return () => clearInterval(timer);
  }, [micReady, state?.status]);

  async function loadSpeech(turn: number) {
    const current = playback.current;
    if (current.stage !== turn) return;
    await Promise.all(clips(turn).filter(clip => !current.urls[clip]).map(async clip => {
      const result = await request(invite, 'speech', { stage: turn, clip });
      const url = URL.createObjectURL(await result.blob());
      if (playback.current !== current || current.urls[clip]) { URL.revokeObjectURL(url); return; }
      current.urls[clip] = url;
    }));
    if (playback.current === current) setLoaded(true);
  }

  useEffect(() => {
    const old = playback.current;
    for (const url of Object.values(old.urls)) URL.revokeObjectURL(url);
    playback.current = { stage, position: 0, urls: {} };
    setLoaded(false);
    setPlaying(false);
    if (stage && !snapshot.current?.processing && invite) {
      void loadSpeech(stage).catch(error => setMessage(friendly(error)));
    }
    // A new turn owns a new set of audio URLs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, invite]);

  async function claim() {
    setBusy(true);
    setMessage('');
    try { sync(await (await request(invite, 'claim', { email: email.trim() })).json()); }
    catch (error) { setMessage(friendly(error)); }
    finally { setBusy(false); }
  }

  async function flushChunks(id: string, turn: number) {
    if (sending.current) await sending.current;
    const run = async () => {
      const target = scope(id, turn);
      const chunks = new Map<string, Chunk>();
      try {
        for (const item of await loadChunks(target)) chunks.set(item.key, item);
      } catch {}
      for (const item of chunkMemory.current.values()) if (item.scope === target) chunks.set(item.key, item);
      const ordered = [...chunks.values()].sort((a, b) => a.createdAt - b.createdAt || a.part - b.part);
      for (const item of ordered) {
        const response = await fetch('/api/interview', {
          method: 'POST', body: item.data, signal: AbortSignal.timeout(5000),
          headers: { 'Content-Type': 'application/octet-stream', 'X-Interview': invite, 'X-Stage': String(item.stage),
            'X-Segment': item.segment, 'X-Part': String(item.part), 'X-Sample-Rate': String(item.rate) },
        });
        if (!response.ok && response.status !== 413) throw new Error('conexao');
        if (response.status === 413) issue('armazenamento', turn);
        chunkMemory.current.delete(item.key);
        await removeChunk(item.key).catch(() => {});
      }
    };
    if (!sending.current) {
      sending.current = run();
      const own = sending.current;
      try { await own; } finally { if (sending.current === own) sending.current = null; }
    } else await sending.current;
  }

  async function stopCapture() {
    const current = capture.current;
    if (!current) return;
    capture.current = null;
    setRecording(false);
    await new Promise<void>(resolve => {
      const timer = window.setTimeout(resolve, 300);
      current.stop = () => { clearTimeout(timer); resolve(); };
      current.node.port.postMessage('stop');
    });
    current.node.disconnect();
    current.silence.disconnect();
    current.node.port.close();
    await Promise.allSettled([...pendingCaptures.current]);
  }

  async function startCapture(next: CandidateState) {
    if (capture.current || !next.id || !next.stage || !next.deadline || next.processing ||
      next.deadline <= Date.now() + offset.current) return;
    const { id, stage: turn } = next;
    const { context, source } = await prepareMic();
    if (capture.current || snapshot.current?.stage !== turn || next.deadline <= Date.now() + offset.current) return;
    const node = new AudioWorkletNode(context, 'interview-capture');
    const silence = context.createGain();
    silence.gain.value = 0;
    source.connect(node);
    node.connect(silence);
    silence.connect(context.destination);
    const current: Capture = { node, silence };
    const segment = crypto.randomUUID();
    let part = 0;
    node.port.onmessage = ({ data }) => {
      if (data.type === 'stopped') { source.disconnect(node); current.stop?.(); return; }
      const index = part++;
      const target = scope(id, turn);
      const item: Chunk = { key: target + ':' + segment + ':' + index, scope: target,
        stage: turn, segment, part: index, rate: context.sampleRate, data: data.buffer, createdAt: Date.now() };
      chunkMemory.current.set(item.key, item);
      const saved = saveChunk(item).catch(() => { issue('armazenamento', turn); });
      pendingCaptures.current.add(saved);
      void saved.finally(() => {
        pendingCaptures.current.delete(saved);
        if (!finishLock.current) void flushChunks(id, turn).catch(() => {});
      });
    };
    node.onprocessorerror = () => {
      void stopCapture();
      setMessage('A gravação foi interrompida. Retome o microfone para continuar dentro do prazo.');
      issue('gravacao');
    };
    capture.current = current;
    node.port.postMessage({ type: 'deadline', time: context.currentTime + (next.deadline - Date.now() - offset.current) / 1000 });
    node.port.postMessage('start');
    setRecording(true);
  }

  async function beginTurn(turn: number) {
    setWaitingToBegin(true);
    try {
      const next: CandidateState = await (await request(invite, 'begin', { stage: turn })).json();
      sync(next);
      setWaitingToBegin(false);
      if (turn !== 2) {
        try { await startCapture(next); }
        catch (error) { setMessage(friendly(error)); issue('microfone'); }
      }
    } catch (error) {
      setMessage(friendly(error));
      issue('conexao');
    }
  }

  async function playPart(turn: number, rest: boolean, one?: Clip) {
    const current = playback.current;
    const player = audio.current;
    if (!player || turn !== current.stage) return;
    const order = clips(turn);
    const clip = one ?? order[current.position];
    if (!clip || !current.urls[clip]) return;
    player.src = current.urls[clip]!;
    capture.current?.node.port.postMessage('pause');
    setPlaying(true);
    const mediaError = () => {
      player.onended = null;
      player.onerror = null;
      setPlaying(false);
      capture.current?.node.port.postMessage('start');
      setMessage(errors.reproduzir);
      issue('reproducao');
    };
    player.onerror = mediaError;
    player.onended = () => {
      player.onerror = null;
      if (current !== playback.current) return;
      if (rest && ++current.position < order.length) {
        void playPart(turn, true);
        return;
      }
      setPlaying(false);
      capture.current?.node.port.postMessage('start');
      if (rest && !snapshot.current?.deadline) void beginTurn(turn);
    };
    try { await player.play(); } catch { mediaError(); }
  }

  async function playQuestion() {
    setMessage('');
    try {
      if (isOral && !state?.deadline) await prepareMic();
      await playPart(stage, !state?.deadline, state?.deadline ? 'question' : undefined);
    } catch (error) { setMessage(friendly(error)); issue('microfone'); }
  }

  async function finish() {
    const next = snapshot.current;
    if (!next?.stage || !next.id || !next.deadline || next.processing || finishLock.current) return;
    finishLock.current = true;
    setFinishing(true);
    setMessage('');
    try {
      audio.current?.pause();
      setPlaying(false);
      await stopCapture();
      if (next.stage !== 2) await flushChunks(next.id, next.stage);
      const { text, revision } = textRef.current;
      const fields = next.stage === 2 ? { stage: next.stage, text, revision } : { stage: next.stage };
      const result: CandidateState = await (await request(invite, 'finish', fields)).json();
      if (next.stage === 2 && (result.processing || result.stage !== 2)) clearDraft(next.id);
      sync(result);
    } catch (error) {
      setMessage(friendly(error));
      issue('conexao');
    } finally {
      finishLock.current = false;
      setFinishing(false);
    }
  }

  useEffect(() => {
    if (!invite || !state?.deadline || !online || (!state.processing && seconds !== 0)) return;
    const poll = () => {
      if (snapshot.current?.processing) void refresh().catch(() => {});
      else void finish();
    };
    const timer = window.setInterval(poll, 1800);
    return () => clearInterval(timer);
    // The timer delegates to the current turn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invite, online, seconds === 0, state?.deadline, state?.processing]);

  useEffect(() => {
    if (seconds === 0 && !state?.processing && !finishing) void finish();
    // Stop capture at the deadline even when offline.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seconds, state?.processing]);

  useEffect(() => {
    if (!online || !state?.id || !stage || !isOral) return;
    const id = state.id;
    void flushChunks(id, stage).catch(() => {});
    // A reconnect or reload drains any durable recording.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, stage, state?.id]);

  useEffect(() => {
    if (stage !== 2 || !state?.deadline || state.processing || seconds === 0 || !online || !textRef.current.revision) return;
    const timer = window.setTimeout(() => {
      const { text, revision } = textRef.current;
      void request(invite, 'draft', { stage, text, revision }).catch(() => issue('conexao'));
    }, 250);
    // The server accepts revisions in order, including edits restored after a reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, stage, online, state?.deadline, state?.processing, seconds === 0]);

  function updateDraft(value: string) {
    if (sentenceCount(value) > 2) { setMessage(errors.duas_frases); return; }
    const revision = Math.max(Date.now(), textRef.current.revision + 1);
    textRef.current = { text: value, revision };
    setDraft(value);
    setMessage('');
    if (state?.id) {
      try { localStorage.setItem('sphinx-draft:' + state.id, JSON.stringify(textRef.current)); } catch {}
    }
  }

  async function resumeMicrophone() {
    setMessage('');
    try {
      if (state) await startCapture(state);
    } catch (error) { setMessage(friendly(error)); issue('microfone'); }
  }

  if (!state) return <main className="frame narrow journey"><section className="card">
    <h1>Acesso à entrevista</h1>
    <p role="status">{message || 'Abrindo convite…'}</p>
    {message && invite && <button onClick={() => void refresh().catch(error => setMessage(friendly(error)))}>Tentar novamente</button>}
  </section></main>;

  if (state.status === 'pending') return <main className="frame narrow journey">
    <section className="card">
      <div className="eyebrow">Seu convite</div>
      <h1>Antes de começar</h1>
      <p>Você vai responder {state.totalStages === 5 ? 'cinco perguntas, incluindo um enigma de lógica' : 'três perguntas sobre o mesmo atendimento fictício'}. Cada resposta tem até 90 segundos.</p>
      <ol className="agenda">{(state.totalStages === 5 ? JOB_STAGES : STAGES).map((label, index) => <li key={label}><span>{index + 1}</span>{label}</li>)}</ol>
      <div className="microphone">
        <div><h2>Teste o microfone</h2><p>Fale algumas palavras e confira se o medidor reage.</p></div>
        <button className="secondary" disabled={busy} onClick={() => void testMic()}>{micReady ? 'Testar novamente' : 'Ativar microfone'}</button>
        {micReady && <meter aria-label="Nível do microfone" min={0} max={100} value={level} />}
        {micTested && <span role="status" className="success">Sinal detectado</span>}
      </div>
      <label className="field">Seu e-mail para contato<input type="email" required maxLength={254} value={email} onChange={event => setEmail(event.target.value)} placeholder="voce@exemplo.com" /></label>
      <div className="privacy">
        <h2>Como suas respostas são usadas</h2>
        <p>O responsável pela vaga verá seu e-mail, suas respostas, transcrições e uma avaliação sugerida. Seu e-mail será usado para contato sobre o resultado. A ElevenLabs processa a voz e a OpenAI ajuda a preparar perguntas e a avaliação. O áudio registrado é descartado após a transcrição. O teste do microfone fica neste dispositivo.</p>
        <label className="check"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} /> Li e concordo em iniciar a entrevista.</label>
      </div>
      {message && <p className="notice" role="alert">{message}</p>}
      <button disabled={busy || !consent || !micReady || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())} onClick={() => void claim()}>{busy ? 'Preparando…' : 'Iniciar entrevista'}</button>
    </section>
  </main>;

  if (state.status !== 'active') {
    const content = {
      completed: ['Entrevista enviada', 'Suas respostas foram registradas. Obrigado por participar.'],
      expired: ['Convite expirado', 'Peça um novo convite ao responsável pela entrevista.'],
      empty: ['Entrevista indisponível', 'Os cenários disponíveis foram usados. Entre em contato com o responsável pela vaga.'],
      failed: ['Entrevista interrompida', 'As respostas recebidas ficam preservadas. O responsável pela vaga pode tentar reprocessá-las.'],
    }[state.status];
    return <main className="frame narrow journey"><section className="card hero">
      <div className="eyebrow">0xAI Career vetting system</div><h1>{content[0]}</h1><p>{content[1]}</p>
      {state.status === 'failed' && <button className="secondary" onClick={() => void refresh().catch(error => setMessage(friendly(error)))}>Verificar situação</button>}
      {message && <p role="alert">{message}</p>}
    </section></main>;
  }

  return <main className="frame narrow journey">
    <nav className="progress" aria-label="Progresso da entrevista">{(state.totalStages === 5 ? JOB_STAGES : STAGES).map((label, index) => <span key={label}
      aria-current={index + 1 === stage ? 'step' : undefined} className={index + 1 <= stage ? 'reached' : ''}>{index + 1}<span>{label}</span></span>)}</nav>
    <section className="card interview-card">
      <div className="turn-heading">
        <div><div className="eyebrow">Etapa {stage} de {state.totalStages || 3}</div><h1>{(state.totalStages === 5 ? JOB_STAGES : STAGES)[stage - 1]}</h1></div>
        <div className={'timer' + (seconds !== null && seconds <= 15 ? ' urgent' : '')} aria-label="Tempo restante">
          {Math.floor((seconds ?? TURN_SECONDS) / 60)}:{String((seconds ?? TURN_SECONDS) % 60).padStart(2, '0')}
        </div>
      </div>
      {stage === 1 && !state.deadline && <p>{state.totalStages === 5 ? JOB_INTRO : INTRO}</p>}
      {state.messages && <div className="slack" aria-label="Mensagens do Slack em inglês">
        {state.messages.map((item, index) => <div key={item}><strong>{index === 0 ? 'Mensagem inicial' : 'Atualização'}</strong><p lang="en">{item}</p></div>)}
      </div>}
      <p className="question">{state.question}</p>
      <audio ref={audio} preload="auto" playsInline />
      {!online && <p role="status" className="notice">{state.deadline && !state.processing
        ? errors.conexao : 'Sem conexão. Conecte-se à internet para continuar.'}</p>}
      {message && <p className="notice" role="alert">{message}</p>}
      {waiting ? <p role="status" className="working">Salvando a resposta e preparando a próxima etapa…</p> :
        !state.deadline ? <div className="actions">
          {waitingToBegin ? <button disabled={!online} onClick={() => void beginTurn(stage)}>Iniciar o tempo</button> :
            <button disabled={!online || playing || busy} onClick={() => {
              if (loaded) void playQuestion();
              else {
                setBusy(true);
                setMessage('');
                void loadSpeech(stage).catch(error => setMessage(friendly(error))).finally(() => setBusy(false));
              }
            }}>{playing ? 'Reproduzindo…' : loaded ? (stage === 1 ? 'Ouvir a entrevista' : 'Ouvir a pergunta') : busy ? 'Carregando…' : 'Carregar áudio'}</button>}
          <p className="muted">O tempo começa quando o áudio terminar.</p>
        </div> : <>
          {isOral ? <div className="microphone">
            <strong className={recording ? 'recording' : ''}>{recording ? 'Gravando sua resposta' : 'Microfone pausado'}</strong>
            {!recording && !!seconds && <button className="secondary" onClick={() => void resumeMicrophone()}>Retomar microfone</button>}
          </div> : <label className="field">Sua resposta em inglês
            <textarea lang="en" value={draft} disabled={!seconds} maxLength={600} rows={4}
              onChange={event => updateDraft(event.target.value)} placeholder="Escreva até duas frases..." />
          </label>}
          <div className="actions">
            <button onClick={() => void finish()} disabled={!online || !seconds}>Concluir resposta</button>
            <button className="secondary" disabled={!loaded || playing || !seconds} onClick={() => void playQuestion()}>Repetir pergunta</button>
            {stage === 1 && <button className="secondary" disabled={!loaded || playing || !seconds} onClick={() => void playPart(stage, false, 'meeting')}>Repetir trecho em inglês</button>}
          </div>
        </>}
    </section>
  </main>;
}

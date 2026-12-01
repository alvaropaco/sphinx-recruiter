'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { VoiceConversation } from '@elevenlabs/client';
import { LiveRecorder } from '../../lib/live-recorder';
import { purgeOldChunks } from '../../lib/audio-queue';
import type { MouthCue } from '../../lib/sphinx-motion';
import type { PublicPresenter } from './presenter';
import { openVoice } from './voice-transport';
import { MicrophoneIcon, VoicePanel, VoiceRoom } from './voice-room';

export type RoomState = {
  flow: 3; mock: boolean; now: number; status: 'pending' | 'active' | 'completed'; title: string;
  room: PublicPresenter; id?: string; seen?: string; notice?: string; needsMic: boolean;
  stage?: number; totalStages: number; turn?: string; label?: string; mode?: 'oral' | 'written'; duration?: number;
  question?: string; deadline?: number; draft?: string; revision?: number; processing?: boolean;
};

export async function roomRequest<T = RoomState>(invite: string, action: string, fields = {}): Promise<T> {
  const response = await fetch('/api/interview', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ invite, action, ...fields }), signal: AbortSignal.timeout(12_000),
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status });
  return result;
}
type Draft = { text: string; revision: number; expires: number };
const blank = (): Draft => ({ text: '', revision: 0, expires: 0 });
const draftKey = (turn: string) => 'sphinx-written:' + turn;
function cookieChoice() {
  try { return sessionStorage.getItem('sphinx-cookies') !== null; } catch { return false; }
}

function savedDraft(state: RoomState): Draft {
  const latest = { text: state.draft || '', revision: state.revision || 0, expires: Date.now()+86_400_000 };
  if (state.turn) {
    try {
      const stored = JSON.parse(localStorage.getItem(draftKey(state.turn)) || 'null') as Draft | null;
      if (stored && stored.expires > Date.now() && stored.revision > latest.revision) return stored;
    } catch {}
  }
  return latest;
}

export function ConfigurableRoom({ initial, invite }: { initial: RoomState; invite: string }) {
  const [state, setState] = useState(initial);
  const snapshot = useRef(initial);
  const offset = useRef(initial.now-Date.now());
  const [clock, setClock] = useState(() => Date.now());
  const [privacy, setPrivacy] = useState(() => initial.status !== 'pending' || cookieChoice());
  const [approved, setApproved] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [connected, setConnected] = useState(false);
  const [draft, setDraft] = useState(() => savedDraft(initial));
  const draftRef = useRef(draft);
  const conversation = useRef<VoiceConversation | null>(null);
  const mouth = useRef<MouthCue[]>([]);
  const recorder = useRef<LiveRecorder | null>(null);
  const connecting = useRef(false);
  const saving = useRef(false);
  const active = useRef(true);
  const permission = useRef(false);
  const attempted = useRef<string | undefined>(undefined);
  const finishingTurn = useRef<string | undefined>(undefined);

  const stopVoice = useCallback(() => {
    const instance = conversation.current;
    conversation.current = null;
    mouth.current = [];
    instance?.setMicMuted(true);
    void instance?.endSession().catch(() => {});
    setSpeaking(false);
    setConnected(false);
  }, []);

  const apply = useCallback((next: RoomState) => {
    const prior = snapshot.current;
    if (prior.id && (!next.id || (prior.stage || 0) > (next.stage || 0) || (prior.status === 'completed' && next.status !== 'completed'))) return;
    if (prior.turn !== next.turn || next.status === 'completed') {
      stopVoice();
      void recorder.current?.close();
      recorder.current?.clearManifest();
      recorder.current = null;
      if (prior.turn) {
        try { localStorage.removeItem(draftKey(prior.turn)); } catch {}
      }
      draftRef.current = next.status === 'completed' ? blank() : savedDraft(next);
      setDraft(draftRef.current);
    }
    offset.current = next.now - Date.now();
    snapshot.current = next;
    setState(next);
  }, [stopVoice]);

  const captureFor = useCallback((turn: RoomState) => {
    if (!turn.id || !turn.stage || !turn.turn || !turn.deadline || !turn.duration) return null;
    return new LiveRecorder(invite,turn.id,turn.stage,turn.deadline,offset.current,setError,{ turn:turn.turn, seconds:turn.duration });
  }, [invite]);

  const refresh = useCallback(() => roomRequest(invite,'state').then(apply), [invite,apply]);

  const finish = useCallback(async () => {
    const value = snapshot.current;
    if (!value.turn || !value.deadline || value.status !== 'active' || saving.current) return;
    saving.current = true;
    finishingTurn.current = value.turn;
    setBusy(true);
    setError('');
    stopVoice();
    try {
      const capturing = value.mode === 'oral' ? recorder.current || captureFor(value) : null;
      if (capturing) {
        recorder.current = capturing;
        await capturing.stop().catch(() => {});
      }
      const next = await roomRequest(invite,'finish',{
        turn: value.turn, ...(capturing ? { manifest: capturing.manifest() } :
          { text: draftRef.current.text, revision: draftRef.current.revision }),
      });
      apply(next);
    } catch {
      setError('Não foi possível confirmar o envio. Tente novamente.');
      await refresh().catch(() => {});
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }, [invite,apply,captureFor,refresh,stopVoice]);

  const connect = useCallback(async () => {
    const value = snapshot.current;
    if (!value.turn || value.mode !== 'oral' || value.processing || connecting.current || conversation.current || finishingTurn.current === value.turn) return;
    connecting.current = true;
    setError('');
    let instance: VoiceConversation | undefined;
    let presented = false;
    const segment = crypto.randomUUID();
    try {
      if (!permission.current) {
        const microphone = await navigator.mediaDevices.getUserMedia({ audio:true });
        microphone.getTracks().forEach(track => track.stop());
        permission.current = true;
      }
      const credentials = await roomRequest<Parameters<typeof openVoice>[0]>(invite,'voice_session',{ turn:value.turn });
      async function startCapture(next: RoomState) {
        if (!active.current || next.turn !== value.turn || finishingTurn.current === value.turn || !next.deadline) return;
        if (!recorder.current) {
          const capturing = captureFor(next);
          recorder.current = capturing;
          try { await capturing?.start(); }
          catch {
            recorder.current = null;
            setError('A gravação do microfone foi interrompida. Reconecte para continuar.');
            stopVoice();
            return;
          }
        }
        instance?.setMicMuted(false);
      }
      instance = await openVoice(credentials, {
        mode: speaking => {
          if (snapshot.current.turn !== value.turn || finishingTurn.current === value.turn) return;
          setSpeaking(speaking);
          if (speaking) presented = true;
          if (!speaking && presented && !snapshot.current.deadline)
            void roomRequest(invite,'begin',{ turn:value.turn }).then(next => { apply(next); return startCapture(next); })
              .catch(() => { setError('Não foi possível iniciar o cronômetro.'); stopVoice(); });
        },
        cues: cues => { mouth.current = cues.length ? [...mouth.current.filter(cue => cue.end > performance.now()),...cues] : []; },
        message: (role,text,event) => {
          if (snapshot.current.turn !== value.turn || !snapshot.current.deadline || finishingTurn.current === value.turn || !text.trim()) return;
          void roomRequest(invite,'voice_transcript',{ turn:value.turn,segment,role,text:text.slice(0,4000),event }).catch(() => {});
          if (role === 'user' && /^(?:(?:eu|já)\s+)?(?:terminei|concluí|finalizei)[.!\s]*$/i.test(text.trim())) void finish();
        },
        disconnected: () => {
          if (snapshot.current.turn !== value.turn) return;
          stopVoice();
          setError('A voz foi interrompida. Reconecte para continuar.');
        },
      }, true);
      if (!active.current || snapshot.current.turn !== value.turn || finishingTurn.current === value.turn) {
        await instance.endSession();
        return;
      }
      conversation.current = instance;
      setConnected(true);
      if (value.deadline) await startCapture(snapshot.current);
    } catch {
      setError(permission.current ? 'Não foi possível conectar à voz. Tente novamente.' : 'Permita o acesso ao microfone no navegador e tente novamente.');
    } finally {
      connecting.current = false;
    }
  }, [apply,captureFor,finish,invite,stopVoice]);

  useEffect(() => {
    active.current = true;
    void purgeOldChunks().catch(() => {});
    try {
      const keys = Object.keys(localStorage).filter(key => key.startsWith('sphinx-written:') || key.startsWith('live-recording:'));
      for (const key of keys) if ((JSON.parse(localStorage.getItem(key) || '{}').expires || 0) <= Date.now()) localStorage.removeItem(key);
    } catch {}
    return () => { active.current = false; stopVoice(); void recorder.current?.close(); };
  }, [stopVoice]);

  useEffect(() => {
    if (state.status !== 'active') return;
    const timer = window.setInterval(() => setClock(Date.now()), 200);
    const poll = window.setInterval(() => { if (snapshot.current.processing) void refresh().catch(() => {}); }, 1200);
    const online = () => { void refresh().catch(() => {}); };
    window.addEventListener('online',online);
    return () => { clearInterval(timer); clearInterval(poll); window.removeEventListener('online',online); };
  }, [state.status,refresh]);

  useEffect(() => {
    if (state.status !== 'active' || !state.turn || state.processing || attempted.current === state.turn) return;
    attempted.current = state.turn;
    if (state.mode === 'oral') void connect();
    else if (!state.deadline) void roomRequest(invite,'begin',{ turn:state.turn }).then(apply)
      .catch(() => setError('Não foi possível iniciar o cronômetro.'));
  }, [apply,connect,invite,state.deadline,state.mode,state.processing,state.status,state.turn]);

  useEffect(() => {
    if (state.status === 'active' && state.turn && state.deadline && !state.processing &&
        state.deadline <= clock+offset.current && finishingTurn.current !== state.turn) void finish();
  }, [state.status,state.turn,state.deadline,state.processing,clock,finish]);

  useEffect(() => {
    if (!state.turn || state.mode !== 'written' || !state.deadline || state.processing || !draft.revision) return;
    const timer = window.setTimeout(() => {
      if (finishingTurn.current !== state.turn && Date.now()+offset.current < state.deadline!)
        void roomRequest(invite,'draft',{ turn:state.turn,text:draft.text,revision:draft.revision }).catch(() => {});
    }, 450);
    return () => clearTimeout(timer);
  }, [draft,invite,state.mode,state.turn,state.processing,state.deadline]);

  async function enter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!approved) return;
    setBusy(true);
    setError('');
    try {
      const email = new FormData(event.currentTarget).get('email');
      apply(await roomRequest(invite,'claim',{ email,seen:state.seen }));
    } catch (cause) {
      if ((cause as { status?: number }).status === 409) {
        setApproved(false);
        await refresh().catch(() => {});
        setError('A vaga foi atualizada. Revise o aviso para continuar.');
      } else setError('Não foi possível abrir a entrevista. Confira o endereço ou tente novamente.');
    } finally {
      setBusy(false);
    }
  }

  const seconds = state.deadline ? Math.min(state.duration || 300,Math.max(0,Math.ceil((state.deadline-clock-offset.current)/1000))) : state.duration;
  const timer = seconds === undefined ? '—' : Math.floor(seconds/60) + ':' + String(seconds%60).padStart(2,'0');
  const message = error && <p role="alert" className="voice-notice">{error}</p>;

  return <VoiceRoom presentation={state.room} live={state.status==='active'} speaking={speaking} conversation={conversation} mouth={mouth}>
    {!privacy ? <VoicePanel eyebrow="Privacidade" title="Uma conversa, com privacidade.">
      <p>Usamos o armazenamento necessário para manter sua sessão e recuperar envios pendentes. Sua escolha vale nesta aba.</p>
      <div className="voice-actions">{['Só os necessários','Aceitar e continuar'].map((label, index) =>
        <button key={label} className={index===0 ? 'voice-secondary' : ''} onClick={() => { try { sessionStorage.setItem('sphinx-cookies',String(index)); } catch {} setPrivacy(true); }}>{label}</button>)}</div>
    </VoicePanel> : state.status === 'pending' ? <VoicePanel eyebrow={state.room.name} title={state.title}>
      <p>{state.room.welcome} {state.totalStages} {state.totalStages===1 ? 'pergunta' : 'perguntas'}.</p>
      <p>{state.notice}</p>
      <form onSubmit={enter}>
        <label className="voice-field">E-mail para contato<input name="email" type="email" required maxLength={254} autoComplete="email" /></label>
        <label className="voice-consent"><input type="checkbox" checked={approved} onChange={event => setApproved(event.target.checked)} />Li o aviso sobre o uso dos meus dados.</label>
        {message}
        <button className="voice-full" disabled={busy || !approved}>{state.needsMic && <MicrophoneIcon />} Iniciar entrevista</button>
      </form>
    </VoicePanel> : state.status === 'completed' ? <VoicePanel eyebrow={state.room.name} title="Entrevista enviada.">
      <p>{state.room.closing}</p>
    </VoicePanel> : <VoicePanel eyebrow={`Etapa ${state.stage} de ${state.totalStages}`} title={state.label || 'Preparando a próxima pergunta'}>
      <div className="voice-progress"><span>{state.mode==='written' ? 'Resposta por escrito' : 'Resposta por voz'}</span>
        <strong aria-label="Tempo restante">{timer}</strong></div>
      {state.question && <p>{state.question}</p>}
      {state.processing ? <div className="voice-status" role="status">{state.turn ? 'Confirmando o envio da resposta' : 'Preparando a próxima pergunta'}</div> :
        state.mode==='written' && state.deadline ? <label className="voice-field">Sua resposta
          <textarea value={draft.text} rows={5} maxLength={4000} disabled={busy || seconds===0} onChange={event => {
            const next = { text:event.target.value, revision:draftRef.current.revision+1, expires:Date.now()+86_400_000 };
            draftRef.current=next; setDraft(next);
            try { localStorage.setItem(draftKey(state.turn!),JSON.stringify(next)); } catch {}
          }} /></label> : <div className="voice-status" role="status">{speaking ? 'Entrevistadora falando' : connected ? 'Ouvindo você' : 'Conectando à sala'}</div>}
      {message}
      {state.mode==='oral' && !connected && !state.processing && seconds!==0 && <button className="voice-full voice-secondary" onClick={() => void connect()}>Reconectar voz</button>}
      {state.mode==='written' && !state.deadline && !!error && <button className="voice-full" onClick={() => void roomRequest(invite,'begin',{turn:state.turn}).then(apply).catch(() => {})}>Iniciar cronômetro</button>}
      {state.deadline && <button className="voice-full" disabled={busy} onClick={() => void finish()}>
        {busy ? 'Salvando…' : seconds===0 || state.processing ? 'Tentar enviar novamente' : 'Concluir resposta'}</button>}
    </VoicePanel>}
  </VoiceRoom>;
}

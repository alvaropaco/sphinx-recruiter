'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Presentation } from './presentation';
import { Team } from './team';
import { Vacancies } from './vacancies';
import { CRITERIA, JOB_CRITERIA, JOB_STAGES, STAGES } from '../../lib/shared';

type Status = 'pending' | 'active' | 'completed' | 'failed';
type ListItem = {
  id: string; candidate_name: string; status: Status; stage: number; expires_at: string | null;
  created_at: string; completed_at: string | null; bank_issue: boolean;
};
type Workspace = { company: { id:string; name:string; role:string; slug:string }; memberships: {id:string;name:string}[]; configurable:boolean };
type ReviewSuggestion = { score:number|null; evidence:string; rationale:string; turn?:string|null };
type InterviewDefinition = { criteria:{id:string;label:string}[]; questions:{id:string;label:string;mode:string;seconds:number}[] };
type Disposition = 'advance'|'hold'|'decline';
type Scores = Partial<Record<typeof JOB_CRITERIA[number][0], number | null>>;
type Invitation = { id?: string; link: string; expiresAt: string | null; qr: string };
type InterviewDetail = {
  id: string; candidate_name: string; candidate_email: string | null; profile: string; job_description: string; flow_version: number; riddle_solution: string | null; status: Status; can_share: boolean;
  created_at: string; expires_at: string | null; reviewer_scores: Scores; reviewer_notes: string;
  evaluation: Record<string, ReviewSuggestion> | null;
  definition: InterviewDefinition | null; assessment_status: string | null;
  decision: {disposition:Disposition;notes:string;created_at:string} | null;
  events: { stage: number; code: string; attempts: number; last_seen: string }[];
  agent_messages: { stage: number; text: string }[];
  recordings: { stage: number; segment: string; started_at: string }[];
  turns: {
    stage: number; answer_state:string|null; configurable_turn:string|null; question: string; response: string | null; draft: string; messages: string[] | null;
    meeting_script: string | null; reference_source: string | null; reference_quote: string | null;
    opened_at: string | null; deadline: string | null; submitted_at: string | null; completion_reason: string | null;
  }[];
};
type Results = { interviews: ListItem[]; remaining: number; riddlesRemaining: number; links: { id: string; label: string; expires_at: string | null; created_at: string }[] };
const labels: Record<Status, string> = { pending: 'Pendente', active: 'Em andamento', completed: 'Concluída', failed: 'Com falha' };
const statusOptions = ['pending', 'active', 'completed', 'failed'] as const;
const labelsEvents: Record<string, string> = {
  microfone: 'Microfone indisponível', gravacao: 'Gravação interrompida', conexao: 'Falha de conexão',
  reproducao: 'Falha de reprodução', armazenamento: 'Falha de armazenamento de áudio', sintese: 'Falha na síntese de voz',
  sintese_pagamento: 'Síntese bloqueada por pendência de pagamento na ElevenLabs',
  redacao_indisponivel: 'Perguntas de reserva usadas', redacao_similar: 'Redação similar rejeitada',
  adaptacao_indisponivel: 'Adaptação local usada', transcricao: 'Falha de transcrição', sem_transcricao: 'Sem transcrição disponível',
  avaliacao: 'Falha na avaliação sugerida', processamento: 'Falha de processamento', banco_esgotado: 'Banco de perguntas esgotado',
};
const labelsErrors: Record<string, string> = {
  credenciais: 'Senha inválida.', muitas_tentativas: 'Aguarde alguns minutos e tente novamente.',
  dados_invalidos: 'Confira os campos e tente novamente.', banco_esgotado: 'O banco de cenários inéditos está esgotado.',
  convite_indisponivel: 'O convite expirou ou já foi usado.', login: 'Sua sessão expirou. Entre novamente.',
  sessao_indisponivel: 'Entrevista indisponível.',
  empresa_indisponivel:'Seu acesso a esta empresa mudou. Entre novamente.',
  entre_para_ativar:'Entre com a conta convidada para concluir a ativação.',
  ativacao_indisponivel:'O convite de ativação já foi usado ou expirou.',
};
const date = (value: string | null) => value ? new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short', timeStyle: 'short',
}).format(new Date(value)) : '—';

async function api(action: string, payload?: unknown) {
  const response = await fetch('/api/admin/' + action, payload === undefined ? { cache: 'no-store' } : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

export function Admin({ legacyTestLogin = false }: { legacyTestLogin?:boolean }) {
  const [workspace,setWorkspace] = useState<Workspace>();
  const [tab,setTab] = useState<'interviews'|'vacancies'|'presentation'|'team'>('interviews');
  const [activation,setActivation] = useState('');
  const [existingAccount,setExistingAccount] = useState(false);
  const [disposition,setDisposition] = useState<Disposition>('hold');
  const [confirmDeletion,setConfirmDeletion] = useState(false);
  const [logged, setLogged] = useState<boolean>();
  const [listing, setListing] = useState<Results>();
  const [detail, setDetail] = useState<InterviewDetail>();
  const [view, setView] = useState<string | null>(null);
  const [filter, setFilter] = useState<Status | 'all'>('all');
  const [invite, setInvite] = useState<Invitation>();
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [mark, setMark] = useState<Scores>({});
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState(false);
  const [neverExpires, setNeverExpires] = useState(false);
  const [showCreate, setShowCreate] = useState(false);

  function handle(error: unknown) {
    const code = error instanceof Error ? error.message : '';
    if (code === 'login' || code === 'empresa_indisponivel') {
      setLogged(false); setWorkspace(undefined); setListing(undefined); setDetail(undefined);
    }
    if (code === 'entre_para_ativar') setExistingAccount(true);
    setError(labelsErrors[code] || 'Não foi possível completar esta ação. Tente novamente.');
  }

  async function list() {
    const [result, company] = await Promise.all([api('list'),api('workspace')]);
    setListing(result);
    setWorkspace(company as Workspace);
    setLogged(true);
  }

  useEffect(() => {
    const target = new URLSearchParams(location.search).get('id');
    const fragment = new URLSearchParams(location.hash.slice(1)).get('activate');
    if (fragment && /^[A-Za-z0-9_-]{43}$/.test(fragment)) setActivation(fragment);
    setView(target);
    void list().catch((error: Error) => {
      setLogged(false);
      if (error.message !== 'login') handle(error);
    });
    const restore = () => setView(new URLSearchParams(location.search).get('id'));
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, []);

  useEffect(() => {
    if (!view || !logged) return;
    let active = true;
    void api('detail?id=' + encodeURIComponent(view)).then((result: InterviewDetail) => {
      if (!active) return;
      setDetail(result);
      setNote(result.decision?.notes ?? result.reviewer_notes);
      setDisposition(result.decision?.disposition ?? 'hold');
      setMark(result.reviewer_scores);
    }).catch(error => { if (active) handle(error); });
    return () => { active = false; };
  }, [view, logged]);

  function navigate(id: string | null) {
    history.pushState({}, '', id ? '/admin?id=' + encodeURIComponent(id) : '/admin');
    setView(id);
    setConfirmDeletion(false);
    setDetail(undefined);
    setError('');
    setSaved('');
    setInvite(undefined);
    if (!id) void list().catch(handle);
  }

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    setSaved('');
    try { await work(); } catch (error) { handle(error); }
    finally { setBusy(false); }
  }

  function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void run(async () => {
      const password=fields.get('password');
      const email=fields.get('email');
      if (activation && !existingAccount) {
        await api('activate',{ token:activation,password });
      } else {
        await api('login', legacyTestLogin && !email ? { password } : { email,password });
        if (activation) await api('activate',{ token:activation });
      }
      if (activation) {
        history.replaceState({},'','/admin');
        setActivation(''); setExistingAccount(false);
      }
      await list();
    });
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    void run(async () => {
      setInvite(await api('create', {
        name: fields.get('name'), profile: fields.get('profile'), jobDescription: fields.get('jobDescription'), hours: neverExpires ? null : Number(fields.get('hours')),
      }));
      form.reset();
      setShowCreate(false);
      setNeverExpires(false);
      await list();
    });
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(async () => {
      if (detail?.flow_version===3) await api('decision',{id:view,notes:note,disposition});
      else await api('review', { id: view, notes: note, scores: mark });
      setSaved('Revisão salva.');
    });
  }

  const invitation = invite && <section className="card invite">
    <img src={invite.qr} width={168} height={168} alt="QR code do convite público" />
    <div>
      <div className="eyebrow">Compartilhar convite</div>
      <h2>Link e QR code</h2>
      <p>{invite.expiresAt ? 'Expira em ' + date(invite.expiresAt) : 'Sem expiração'}</p>
      <label className="field">Link público<input readOnly value={invite.link} onFocus={event => event.target.select()} /></label>
      <button className="secondary" onClick={() => void run(async () => {
        await navigator.clipboard.writeText(invite.link);
        setSaved('Link copiado.');
      })}>Copiar link</button>
    </div>
  </section>;

  const feedback = <>{error && <p role="alert" className="notice">{error}</p>}{saved && <p role="status" className="success">{saved}</p>}</>;

  if (!logged || activation) return <main className="frame narrow journey"><section className="card login">
    <div className="eyebrow">Área do responsável</div>
    <h1>{activation ? 'Ative sua conta' : 'Painel privado'}</h1>
    {logged === undefined ? <p role="status">Verificando acesso…</p> : <form onSubmit={login}>
      {(!activation || existingAccount) && !legacyTestLogin && <label className="field">E-mail<input name="email" type="email" required maxLength={254} autoComplete="username"/></label>}
      <label className="field">Senha<input type="password" name="password" autoComplete={activation && !existingAccount ? 'new-password' : 'current-password'}
        minLength={activation && !existingAccount ? 12 : undefined} required maxLength={512} /></label>
      {feedback}
      <button disabled={busy}>{activation && !existingAccount ? 'Ativar conta' : 'Entrar'}</button>
    </form>}
  </section></main>;

  const logout = <button className="secondary" onClick={() => void run(async () => {
    await api('logout', {});
    setLogged(false);
    setWorkspace(undefined);
    setListing(undefined);
    setDetail(undefined);
    setInvite(undefined);
    setNote('');
    setMark({});
  })}>Sair</button>;

  if (view) return <main className="frame dashboard">
    <div className="breadcrumbs"><button className="text-button" onClick={() => navigate(null)}>Entrevistas</button>{logout}</div>
    {feedback}
    {!detail || detail.id !== view ? !error && <p role="status">Carregando entrevista…</p> : <>
      <section className="admin-heading">
        <div><div className="eyebrow">Revisão da entrevista</div><h1>{detail.candidate_name}</h1>
          <p>{detail.candidate_email || 'E-mail ainda não informado'}</p><p>{detail.profile || 'Contexto profissional não informado'}</p></div>
        <span className={'status ' + detail.status}>{labels[detail.status]}</span>
      </section>
      {detail.can_share && <button className="secondary" disabled={busy} onClick={() => void run(async () => {
        setInvite(await api('invite?id=' + encodeURIComponent(detail.id)));
      })}>Mostrar convite</button>}
      {invitation}
      {detail.job_description && <section className="card"><h2>Descrição da vaga</h2><p className="preserve">{detail.job_description}</p></section>}
      {detail.turns.length === 0 && <section className="card"><p>Esta pessoa ainda não iniciou a entrevista.</p></section>}
      {detail.turns.map(turn => <section className="card review-turn" key={turn.stage}>
        <div className="eyebrow">Etapa {turn.stage} de {detail.definition?.questions.length ?? (detail.flow_version === 2 ? 5 : 3)}</div><h2>{detail.definition?.questions[turn.stage-1]?.label ?? (detail.flow_version === 2 ? JOB_STAGES : STAGES)[turn.stage - 1]}</h2>
        <div className="comparison">
          <div><h3>Pergunta exibida</h3><p>{turn.question}</p>
            {turn.meeting_script && <details><summary>Trecho da reunião</summary><p lang="en">{turn.meeting_script}</p></details>}
            {detail.agent_messages.some(message => message.stage === turn.stage) && <details><summary>Falas da entrevistadora</summary>{detail.agent_messages.filter(message => message.stage === turn.stage).map((message, index) => <p key={index}>{message.text}</p>)}</details>}
            {turn.messages && <details><summary>Mensagens do Slack</summary>{turn.messages.map(item => <p key={item} lang="en">{item}</p>)}</details>}
            {turn.reference_source && <p className="small muted">Referência: {turn.reference_source === 'fact' ? 'fato do caso' : turn.reference_source === 'meeting' ? 'resposta da reunião' : 'resposta do Slack'}</p>}
          </div>
          <div><h3>{(detail.definition ? detail.definition.questions[turn.stage-1]?.mode==='written' : turn.stage===2) ? 'Resposta digitada' : 'Transcrição'}</h3>
            <p className="preserve" lang={detail.flow_version!==3 && turn.stage===2 ? 'en' : undefined}>{turn.response || turn.draft || 'Sem resposta disponível.'}</p>
            {turn.answer_state && <p className="muted">{({submitted:'Resposta salva',partial:'Gravação parcial',unanswered:'Sem resposta'})[turn.answer_state]}</p>}
            {turn.stage === 5 && detail.riddle_solution && <p><strong>Gabarito para revisão:</strong> {detail.riddle_solution}</p>}
            {detail.flow_version===3 && detail.recordings.some(recording => recording.stage===turn.stage) &&
              <audio controls preload="none" aria-label={'Áudio da resposta da etapa '+turn.stage} src={'/api/admin/audio?id='+detail.id+'&stage='+turn.stage}/>}
            {detail.flow_version!==3 && detail.recordings.filter(recording => recording.stage === turn.stage).map((recording, index) => <div key={recording.segment}>
              <h3>Áudio da resposta{detail.recordings.filter(item => item.stage === turn.stage).length > 1 ? ' · parte ' + (index + 1) : ''}</h3>
              <audio controls preload="none" aria-label={'Áudio da resposta da etapa ' + turn.stage + ', parte ' + (index + 1)} src={'/api/admin/audio?id=' + encodeURIComponent(detail.id) + '&stage=' + turn.stage + '&segment=' + encodeURIComponent(recording.segment)} />
            </div>)}
            <dl className="times">
              <div><dt>Início</dt><dd>{date(turn.opened_at)}</dd></div>
              <div><dt>Prazo</dt><dd>{date(turn.deadline)}</dd></div>
              <div><dt>{turn.completion_reason === 'timeout' ? 'Enviada por tempo' : 'Envio'}</dt><dd>{date(turn.submitted_at)}</dd></div>
            </dl>
          </div>
        </div>
      </section>)}
      <section className="card">
        <div className="eyebrow">Critérios da entrevista</div><h2>Avaliação e revisão humana</h2>
        <p>As notas sugeridas ajudam na revisão. A decisão final é sua.</p>
        <form onSubmit={review}>
          {detail.definition ? <div className="rubric">{detail.definition.criteria.map(criterion => {
            const suggested=detail.evaluation?.[criterion.id];
            const evidenceStage=detail.turns.find(turn => turn.configurable_turn===suggested?.turn)?.stage;
            return <div key={criterion.id} className="score-row"><div><h3>{criterion.label}</h3>
              {suggested?.score!=null && <p><strong>Sugestão {suggested.score}/2</strong> · {suggested.rationale}</p>}
              {suggested?.evidence ? <blockquote>Etapa {evidenceStage} · “{suggested.evidence}”</blockquote> :
                <p className="muted">{detail.assessment_status==='pending' ? 'Avaliação pendente' : detail.assessment_status==='failed' ? 'Avaliação indisponível' : 'Evidência insuficiente'}</p>}
            </div></div>;
          })}
          <label className="field">Decisão humana<select value={disposition} onChange={e => setDisposition(e.target.value as Disposition)}>
            <option value="hold">Em revisão</option><option value="advance">Avançar</option><option value="decline">Encerrar candidatura</option>
          </select></label>
          {detail.decision && <p>Última decisão em {date(detail.decision.created_at)}.</p>}
          </div> : <div className="rubric">{(detail.flow_version === 2 ? JOB_CRITERIA : CRITERIA).map(([key, label]) => {
            const suggested = detail.evaluation?.[key];
            return <div key={key} className="score-row"><div><h3>{label}</h3>
              {suggested ? <><p><strong>Sugestão {suggested.score}/2</strong> · {suggested.rationale}</p>
                {suggested.evidence && <blockquote>“{suggested.evidence}”</blockquote>}</> : <p className="muted">Sugestão pendente</p>}
            </div><label className="field">Sua nota<select value={mark[key] ?? ''} aria-label={'Sua nota em ' + label}
              onChange={event => setMark({ ...mark, [key]: event.target.value === '' ? null : Number(event.target.value) })}>
              <option value="">Sem nota</option>{[0, 1, 2].map(value => <option key={value} value={value}>{value}</option>)}
            </select></label></div>;
          })}</div>}
          <label className="field">Comentários da revisão<textarea rows={4} maxLength={6000} value={note} onChange={event => setNote(event.target.value)} /></label>
          <button disabled={busy || detail.flow_version===3 && detail.status!=='completed'}>Salvar revisão</button>
          {saved && <p role="status" className="success">{saved}</p>}
        </form>
      </section>
      {workspace?.company.role==='administrator' && detail.flow_version===3 && <section className="card">
        <h2>Dados da entrevista</h2>
        {confirmDeletion ? <div className="workspace-actions"><p>Confirme a exclusão das respostas e gravações desta entrevista.</p>
          <button className="secondary" onClick={() => setConfirmDeletion(false)}>Cancelar</button>
          <button disabled={busy} onClick={() => void run(async () => { await api('delete',{id:detail.id}); navigate(null); })}>Confirmar exclusão</button>
        </div> : <button className="secondary" onClick={() => setConfirmDeletion(true)}>Excluir entrevista</button>}
      </section>}
      {(detail.events.length > 0 || detail.status === 'failed' || detail.assessment_status==='failed') && <section className="card">
        <h2>Ocorrências técnicas</h2>
        <ul className="events">{detail.events.map(event => <li key={event.stage + event.code}>
          <strong>{labelsEvents[event.code] || event.code}</strong><span>{event.stage ? 'Etapa ' + event.stage + ' · ' : ''}{event.attempts} ocorrência(s) · {date(event.last_seen)}</span>
        </li>)}</ul>
        {(detail.status === 'failed' || detail.assessment_status==='failed') && <button disabled={busy} className="secondary" onClick={() => void run(async () => {
          await api('retry', { id: detail.id });
          const result = await api('detail?id=' + detail.id);
          setDetail(result);
          setSaved('Reprocessamento solicitado.');
        })}>Reprocessar entrevista</button>}
      </section>}
    </>}
  </main>;

  const items = listing?.interviews.filter(item => filter === 'all' || item.status === filter) || [];
  return <main className="frame dashboard">
    <div className="breadcrumbs"><span className="eyebrow">{workspace?.company.name || 'Área do responsável'}</span>{logout}</div>
    {workspace && workspace.memberships.length>1 && <label className="field">Empresa<select value={workspace.company.id} onChange={event => {
      const id=event.target.value;
      void run(async () => { await api('select_company',{id}); setTab('interviews'); setInvite(undefined); setListing(undefined); await list(); });
    }}>{workspace.memberships.map(company => <option key={company.id} value={company.id}>{company.name}</option>)}</select></label>}
    {!legacyTestLogin && workspace && <nav className="workspace-actions workspace-nav" aria-label="Painel da empresa">
      <button className="secondary" aria-pressed={tab==='interviews'} onClick={() => setTab('interviews')}>Entrevistas</button>
      {workspace.configurable && <button className="secondary" aria-pressed={tab==='vacancies'} onClick={() => setTab('vacancies')}>Vagas</button>}
      {workspace.configurable && workspace.company.role==='administrator' && <button className="secondary" aria-pressed={tab==='presentation'} onClick={() => setTab('presentation')}>Apresentação</button>}
      {workspace.company.role==='administrator' && <button className="secondary" aria-pressed={tab==='team'} onClick={() => setTab('team')}>Equipe</button>}
    </nav>}
    {tab==='vacancies' && <Vacancies key={workspace?.company.id}/>}
    {tab==='presentation' && <Presentation key={workspace?.company.id}/>}
    {tab==='team' && <Team key={workspace?.company.id}/>}
    {tab==='interviews' && <>
    <section className="admin-heading"><div><h1>Entrevistas</h1>
      {workspace?.company.slug==='0xai' && <p>{listing?.riddlesRemaining ?? 0} {(listing?.riddlesRemaining ?? 0) === 1 ? 'enigma lógico inédito disponível' : 'enigmas lógicos inéditos disponíveis'}</p>}</div>
      {workspace?.company.slug==='0xai' && <button disabled={!listing?.riddlesRemaining} onClick={() => { setShowCreate(!showCreate); setInvite(undefined); setSaved(''); }}>{showCreate ? 'Fechar formulário' : 'Novo convite'}</button>}
    </section>
    {workspace?.company.slug==='0xai' && !listing?.riddlesRemaining && <p className="notice">O banco de enigmas inéditos está esgotado.</p>}
    {feedback}
    {showCreate && <section className="card"><h2>Novo convite</h2><form onSubmit={create}>
      <label className="field">Nome do convite<input name="name" required maxLength={150} placeholder="Ex. vaga de operações" /></label>
      <label className="field">Descrição da vaga<textarea name="jobDescription" required rows={7} minLength={30} maxLength={8000} placeholder="Descreva as responsabilidades, competências e o contexto da vaga." /></label>
      <label className="field">Contexto profissional (opcional)<textarea name="profile" rows={3} maxLength={2000} placeholder="Ex. experiência com operações e logística" /></label>
      <label className="check"><input type="checkbox" name="never" checked={neverExpires} onChange={event => setNeverExpires(event.target.checked)} /> Convite sem expiração</label>
      <label className="field">Validade em horas<input name="hours" type="number" min={1} max={168} defaultValue={48} disabled={neverExpires} required={!neverExpires} /></label>
      <button disabled={busy}>Gerar convite e QR code</button>
    </form></section>}
    {invitation}
    {!!listing?.links.length && <section className="card sessions">
      <div className="session-heading"><h2>Links públicos</h2></div>
      <ul className="session-list">{listing.links.map(link => <li key={link.id}>
        <button className="session-link" onClick={() => void run(async () => {
          setInvite(await api('invite?id=' + encodeURIComponent(link.id)));
          window.scrollTo({ top: 0, behavior: 'smooth' });
        })}>
          <span><strong>{link.label}</strong><small>{link.expires_at ? 'Expira em ' + date(link.expires_at) : 'Sem expiração'}</small></span>
          <span>Ver link</span>
        </button>
      </li>)}</ul>
    </section>}
    <section className="card sessions">
      <div className="session-heading"><h2>Sessões</h2><button className="secondary" disabled={busy} onClick={() => void run(list)}>Atualizar lista</button></div>
      <div className="filters" aria-label="Filtrar por situação">
        <button className="secondary" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>Todas</button>
        {statusOptions.map(status => <button key={status} className="secondary" aria-pressed={filter === status} onClick={() => setFilter(status)}>{labels[status]}</button>)}
      </div>
      {items.length ? <ul className="session-list">{items.map(item => <li key={item.id}>
        <button className="session-link" onClick={() => navigate(item.id)}>
          <span><strong>{item.candidate_name}</strong><small>{date(item.created_at)}</small></span>
          <span className={'status ' + item.status}>{item.status === 'pending' && item.expires_at && Date.parse(item.expires_at) <= Date.now() ? 'Expirado' : labels[item.status]}</span>
        </button>
        {item.bank_issue && <p className="small notice">Banco de perguntas esgotado para esta sessão.</p>}
      </li>)}</ul> : <p className="empty">Nenhuma sessão nesta situação.</p>}
    </section>
    </>}
  </main>;
}

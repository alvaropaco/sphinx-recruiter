'use client';

import { useEffect, useState } from 'react';
import { starterVacancy, type VacancyDefinition } from '../../lib/vacancy-schema';
import type { PublicPresenter } from '../entrevista/presenter';
import { workspaceRequest, type Choices } from './workspace-api';

type Job = { id:string; draft:VacancyDefinition; draft_version:number; status:'draft'|'open'|'closed'; invite?: {id:string} };
type Preview = { room:PublicPresenter; questions:{ id:string; label:string; mode:string; seconds:number; prompt:string }[] };
type Data = { vacancies:Job[]; choices:Choices; riddles:{ id:number; question:string }[] };
type Invite = { link:string; qr:string; expiresAt:string|null };

export function Vacancies() {
  const [data,setData] = useState<Data>();
  const [draft,setDraft] = useState<VacancyDefinition>();
  const [selected,setSelected] = useState<Job>();
  const [preview,setPreview] = useState<Preview>();
  const [invite,setInvite] = useState<Invite>();
  const [expires,setExpires] = useState('');
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const [err,setError] = useState('');
  const reload = () => workspaceRequest<Data>('vacancies').then(setData);

  useEffect(() => {
    let active=true;
    void workspaceRequest<Data>('vacancies').then(value => { if (active) setData(value); })
      .catch(error => { if (active) setError(error.message); });
    return () => { active=false; };
  },[]);
  function open(job?: Job) {
    setSelected(job); setDraft(job?.draft ?? starterVacancy()); setPreview(undefined); setInvite(undefined); setError(''); setMessage('');
  }
  async function run(action: () => Promise<void>) {
    setError(''); setMessage(''); setBusy(true);
    try { await action(); } catch (error) { setError((error as Error).message); } finally { setBusy(false); }
  }
  function updateQuestion(index:number, changes:Partial<VacancyDefinition['questions'][number]>) {
    setPreview(undefined);
    setDraft(current => current && ({ ...current,questions:current.questions.map((q,i) => i===index ? { ...q,...changes } : q) }));
  }
  function move(index:number, direction:number) {
    if (!draft) return;
    const questions = draft.questions.slice();
    const target = index+direction;
    [questions[index],questions[target]]=[questions[target],questions[index]];
    setDraft({ ...draft,questions }); setPreview(undefined);
  }
  function addQuestion() {
    if (!draft || draft.questions.length>=10) return;
    setDraft({ ...draft,questions:[...draft.questions,{ id:crypto.randomUUID(),label:'Nova etapa',prompt:'',
      source:'authored',mode:'oral',seconds:90,criteria:draft.criteria[0] ? [draft.criteria[0].id] : [] }] });
  }
  async function save(publish:boolean) {
    if (!draft) return;
    const saved = await workspaceRequest<Job>('vacancies',{ action:'save',id:selected?.id,version:selected?.draft_version,draft,publish });
    setSelected({ ...saved,draft });
    await reload();
    setMessage(publish ? 'Entrevista publicada.' : 'Rascunho salvo.');
  }

  return <section className="card workspace-card">
    <div className="session-heading"><div><h2>Vagas</h2><p className="small muted">Configure e publique entrevistas por vaga.</p></div>
      <button onClick={() => open()}>Nova vaga</button></div>
    {err && <p role="alert" className="notice preserve">{err}</p>}
    {message && <p role="status" className="success">{message}</p>}
    {!!data?.vacancies.length && <ul className="session-list">{data.vacancies.map(job => <li key={job.id}>
      <button className="session-link" aria-current={selected?.id===job.id} onClick={() => open(job)}>
        <span><strong>{job.draft.title}</strong><small>{job.draft.questions.length} perguntas</small></span><span>{({draft:'Rascunho',open:'Publicada',closed:'Fechada'})[job.status]}</span>
      </button></li>)}</ul>}
    {draft && <form className="workspace-editor" onSubmit={event => { event.preventDefault(); void run(() => save(false)); }}>
      <div className="session-heading"><h3>{selected ? 'Editar vaga' : 'Nova vaga'}</h3>
        <button type="button" className="secondary" onClick={() => { setDraft(undefined); setPreview(undefined); setInvite(undefined); }}>Fechar</button></div>
      <label className="field">Título da vaga<input required value={draft.title} maxLength={150} onChange={e => setDraft({ ...draft,title:e.target.value })}/></label>
      <label className="field">Descrição da vaga<textarea required value={draft.description} rows={4} maxLength={8000} onChange={e => setDraft({ ...draft,description:e.target.value })}/></label>
      <div className="workspace-columns">
        <label className="field">Avatar<select value={draft.avatar || ''} onChange={e => setDraft({ ...draft,avatar:e.target.value || null })}><option value="">Padrão da empresa</option>
          {data?.choices.avatars.map(choice => <option key={choice.id} value={choice.id}>{choice.name}</option>)}</select></label>
        <label className="field">Voz<select value={draft.voice || ''} onChange={e => setDraft({ ...draft,voice:e.target.value || null })}><option value="">Padrão da empresa</option>
          {data?.choices.voices.map(choice => <option key={choice.id} value={choice.id}>{choice.name}</option>)}</select></label>
      </div>
      <fieldset className="workspace-fieldset"><legend>Critérios da vaga</legend>
        {draft.criteria.map((criterion,i) => <div className="workspace-inline" key={criterion.id}>
          <label className="field">Critério {i+1}<input value={criterion.label} required maxLength={150} onChange={e => setDraft({ ...draft,criteria:draft.criteria.map(c => c.id===criterion.id ? { ...c,label:e.target.value } : c) })}/></label>
          {draft.criteria.length>1 && <button type="button" className="secondary" onClick={() => setDraft({ ...draft,criteria:draft.criteria.filter(c => c.id!==criterion.id),
            questions:draft.questions.map(q => ({ ...q,criteria:q.criteria.filter(id => id!==criterion.id) })) })}>Remover</button>}
        </div>)}
        <button type="button" className="secondary" disabled={draft.criteria.length>=10} onClick={() => setDraft({ ...draft,criteria:[...draft.criteria,{ id:crypto.randomUUID(),label:'' }] })}>Adicionar critério</button>
      </fieldset>
      {draft.questions.map((q,i) => <fieldset className="workspace-fieldset" key={q.id}>
        <legend>Pergunta {i+1}</legend>
        <div className="workspace-actions">
          <button type="button" className="secondary" disabled={i===0} onClick={() => move(i,-1)}>Subir</button>
          <button type="button" className="secondary" disabled={i===draft.questions.length-1} onClick={() => move(i,1)}>Descer</button>
          <button type="button" className="secondary" disabled={draft.questions.length===1} onClick={() => setDraft({ ...draft,questions:draft.questions.filter((_,index) => index!==i) })}>Remover</button>
        </div>
        <label className="field">Título da etapa<input value={q.label} required maxLength={120} onChange={e => updateQuestion(i,{ label:e.target.value })}/></label>
        <div className="workspace-columns">
          <label className="field">Tipo<select value={q.source} onChange={e => updateQuestion(i,{ source:e.target.value as typeof q.source })}>
            <option value="authored">Pergunta própria</option><option value="generated">Assistida por IA</option><option value="riddle">Enigma lógico</option><option value="followup">Pergunta de acompanhamento</option>
          </select></label>
          <label className="field">Resposta<select value={q.mode} onChange={e => updateQuestion(i,{ mode:e.target.value as typeof q.mode })}>
            <option value="oral">Falando</option><option value="written">Digitando</option>
          </select></label>
          <label className="field">Tempo em segundos<input type="number" min={30} max={300} required value={q.seconds} onChange={e => updateQuestion(i,{ seconds:Number(e.target.value) })}/></label>
        </div>
        {q.source==='riddle' ? <label className="field">Enigma<select required value={q.riddleId || ''} onChange={e => updateQuestion(i,{ riddleId:Number(e.target.value) || null })}>
          <option value="">Selecione</option>{data?.riddles.map(riddle => <option key={riddle.id} value={riddle.id}>{riddle.question.slice(0,100)}</option>)}</select></label> :
          <label className="field">Texto da pergunta<textarea value={q.prompt} rows={2} required maxLength={1500} onChange={e => updateQuestion(i,{ prompt:e.target.value })}/></label>}
        {q.source==='followup' && <><label className="field">Pergunta de referência<select required value={q.dependsOn || ''} onChange={e => updateQuestion(i,{ dependsOn:e.target.value || null })}>
          <option value="">Selecione uma pergunta anterior</option>{draft.questions.slice(0,i).map(prior => <option key={prior.id} value={prior.id}>{prior.label}</option>)}</select></label>
          <label className="field">Alternativa se faltar resposta<textarea value={q.fallback || ''} required maxLength={1500} onChange={e => updateQuestion(i,{ fallback:e.target.value })}/></label></>}
        <div className="workspace-actions" aria-label="Vincular critérios">{draft.criteria.map(criterion =>
          <label className="check" key={criterion.id}><input type="checkbox" checked={q.criteria.includes(criterion.id)} onChange={e => updateQuestion(i,{ criteria:e.target.checked ?
            [...q.criteria,criterion.id] : q.criteria.filter(id => id!==criterion.id) })}/>{criterion.label || 'Critério sem título'}</label>)}</div>
        {q.source==='generated' && <button type="button" className="secondary" disabled={busy || !draft.description || !q.criteria.length}
          onClick={() => void run(async () => {
            const { prompt }=await workspaceRequest<{prompt:string}>('vacancies',{ action:'generate',description:draft.description,
              criterion:draft.criteria.find(c => c.id===q.criteria[0])?.label,mode:q.mode });
            updateQuestion(i,{ prompt });
          })}>Gerar pergunta</button>}
      </fieldset>)}
      <div className="workspace-actions">
        <button type="button" className="secondary" disabled={draft.questions.length>=10} onClick={addQuestion}>Adicionar pergunta</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => void run(async () => setPreview(await workspaceRequest('vacancies',{ action:'preview',draft })))}>Prévia</button>
        <button disabled={busy} className="secondary">Salvar rascunho</button>
        <button type="button" disabled={busy} onClick={() => void run(() => save(true))}>Publicar</button>
      </div>
      {preview && <div className="workspace-preview"><h3>Prévia · {preview.room.name}</h3><ol>{preview.questions.map(q => <li key={q.id}><strong>{q.label}</strong> · {q.mode==='oral' ? 'voz' : 'texto'} · {q.seconds}s<p>{q.prompt}</p></li>)}</ol></div>}
      {selected?.status==='open' && <fieldset className="workspace-fieldset"><legend>Convite público</legend>
        <label className="field">Validade em horas<input type="number" min={1} max={8760} value={expires} placeholder="Sem expiração" onChange={e => setExpires(e.target.value)}/></label>
        <div className="workspace-actions">
          <button type="button" disabled={busy} onClick={() => void run(async () => { setInvite(await workspaceRequest('vacancies',{action:'invite',id:selected.id,hours:expires ? Number(expires) : null})); await reload(); })}>Gerar link e QR</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => void run(async () => setInvite(await workspaceRequest('vacancies',{action:'invite',id:selected.id})))}>Ver último link</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => void run(async () => { await workspaceRequest('vacancies',{action:'close',id:selected.id}); setSelected({ ...selected,status:'closed' }); setInvite(undefined); await reload(); })}>Fechar vaga</button>
        </div>
        {invite && <div className="workspace-invite"><img src={invite.qr} alt="QR code para a entrevista" width="130" height="130"/>
          <label className="field">Link público<input readOnly value={invite.link} onFocus={e => e.currentTarget.select()}/></label>
          <button type="button" className="secondary" onClick={() => void run(async () => { await navigator.clipboard.writeText(invite.link); setMessage('Link copiado.'); })}>Copiar</button></div>}
      </fieldset>}
    </form>}
  </section>;
}

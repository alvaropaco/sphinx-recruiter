'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import type { Presentation as Config } from '../../lib/presentation-schema';
import { Presenter, type PublicPresenter } from '../entrevista/presenter';
import { workspaceRequest, type Choices } from './workspace-api';

type Settings = { version:number; draft:Config; published:PublicPresenter; choices:Choices };

export function Presentation() {
  const [settings,setSettings] = useState<Settings>();
  const [preview,setPreview] = useState<PublicPresenter>();
  const [sample,setSample] = useState<string>();
  const [error,setError] = useState('');
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  useEffect(() => {
    let active=true;
    void workspaceRequest<Settings>('presentation').then(value => { if (active) { setSettings(value); setPreview(value.published); } })
      .catch(error => { if (active) setError(error.message); });
    return () => { active=false; };
  },[]);
  useEffect(() => () => { if (sample) URL.revokeObjectURL(sample); },[sample]);
  if (!settings) return <section className="card"><h2>Apresentação</h2>{error ? <p className="notice" role="alert">{error}</p> : <p role="status">Carregando…</p>}</section>;
  const config=settings.draft;
  function update(change:Partial<Config>) { setSettings(current => current && ({ ...current,draft:{...current.draft,...change} })); }
  async function run(action:() => Promise<void>) {
    setError(''); setMessage(''); setBusy(true);
    try { await action(); } catch(error) { setError((error as Error).message); } finally { setBusy(false); }
  }
  async function refreshPreview() {
    const { room }=await workspaceRequest<{ room:PublicPresenter }>('presentation',{action:'preview',config}); setPreview(room);
  }
  async function save(publish:boolean) {
    const result=await workspaceRequest<{version:number}>('presentation',{action:'save',config,version:settings!.version,publish});
    setSettings(current => current && ({ ...current,version:result.version }));
    await refreshPreview();
    setMessage(publish ? 'Apresentação publicada.' : 'Rascunho salvo.');
  }
  return <section className="card workspace-card"><h2>Apresentação da empresa</h2>
    {error && <p className="notice preserve" role="alert">{error}</p>}
    {message && <p className="success" role="status">{message}</p>}
    <form onSubmit={e => { e.preventDefault(); void run(() => save(true)); }}>
      <label className="field">Nome exibido<input value={config.name} required maxLength={150} onChange={e => update({name:e.target.value})}/></label>
      <div className="workspace-columns">
        <label className="field">Destaque<input type="color" value={config.accent} onChange={e => update({accent:e.target.value})}/></label>
        <label className="field">Fundo<input type="color" value={config.background} onChange={e => update({background:e.target.value})}/></label>
        <label className="field">Logotipo<input type="file" accept="image/png,image/webp,image/jpeg" disabled={busy} onChange={e => {
          const image=e.target.files?.[0];
          if (!image) return;
          void run(async () => {
            const response=await fetch('/api/admin/presentation',{method:'POST',body:image,headers:{'Content-Type':'application/octet-stream'}});
            if (!response.ok) throw new Error('Use um logotipo PNG, JPEG ou WebP de até 2 MB e 2048 px.');
            update({logo:(await response.json()).id});
          });
        }}/></label>
      </div>
      <div className="workspace-actions">
        <label className="check"><input type="checkbox" checked={config.showName} onChange={e => update({showName:e.target.checked})}/>Mostrar nome na sala</label>
        <label className="check"><input type="checkbox" checked={config.showLogo} onChange={e => update({showLogo:e.target.checked})}/>Mostrar logotipo na sala</label>
        {config.logo && <button type="button" className="secondary" onClick={() => update({logo:null})}>Remover logotipo</button>}
      </div>
      <label className="field">Boas-vindas<textarea rows={2} value={config.welcome} maxLength={350} onChange={e => update({welcome:e.target.value})}/></label>
      <label className="field">Encerramento<textarea rows={2} value={config.closing} maxLength={350} onChange={e => update({closing:e.target.value})}/></label>
      <div className="workspace-columns">
        <label className="field">Avatar<select value={config.avatar} onChange={e => update({avatar:e.target.value})}>
          {settings.choices.avatars.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label className="field">Aparência<select value={config.appearance} onChange={e => update({appearance:e.target.value as Config['appearance']})}>
          <option value="natural">Natural</option><option value="subtle">Suave</option><option value="bright">Brilhante</option></select></label>
        <label className="field">Voz<select value={config.voice} onChange={e => { update({voice:e.target.value}); setSample(undefined); }}>
          {settings.choices.voices.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      </div>
      <div className="workspace-actions">
        <button type="button" className="secondary" disabled={busy} onClick={() => void run(async () => {
          const response=await fetch('/api/admin/presentation',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'voice',voice:config.voice})});
          if (!response.ok) throw new Error('A prévia da voz está indisponível.');
          setSample(URL.createObjectURL(await response.blob()));
        })}>Preparar amostra da voz</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => void run(refreshPreview)}>Prévia da sala</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => void run(() => save(false))}>Salvar rascunho</button>
        <button disabled={busy}>Publicar apresentação</button>
      </div>
      {sample && <audio controls aria-label="Amostra da voz" src={sample}/>}
    </form>
    {preview && <div className="workspace-presentation-preview" style={{ background:preview.background,'--room-accent':preview.accent } as CSSProperties}>
      <div className="workspace-preview-avatar"><Presenter config={preview}/></div>
      <div className="workspace-preview-caption">
        {preview.showLogo && preview.logo && <img src={preview.logo} alt="" width="38" height="38"/>}
        {preview.showName && <strong>{preview.name}</strong>}<p>{preview.welcome}</p>
      </div>
    </div>}
  </section>;
}

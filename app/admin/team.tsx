'use client';

import { useEffect,useState } from 'react';
import { workspaceRequest } from './workspace-api';

type Member = { id:string; email:string; role:string; active:boolean };
export function Team() {
  const [members,setMembers] = useState<Member[]>([]);
  const [link,setLink] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const refresh = () => workspaceRequest<{members:Member[]}>('team').then(result => setMembers(result.members));
  useEffect(() => {
    let active=true;
    void workspaceRequest<{members:Member[]}>('team').then(result => { if (active) setMembers(result.members); })
      .catch(cause => { if (active) setError(cause.message); });
    return () => { active=false; };
  },[]);
  async function run(action:() => Promise<void>) {
    setBusy(true); setError(''); setLink('');
    try { await action(); } catch(cause) { setError((cause as Error).message); } finally { setBusy(false); }
  }
  return <section className="card workspace-card"><h2>Equipe</h2>
    {error && <p className="notice" role="alert">{error}</p>}
    <form className="workspace-inline" onSubmit={e => {
      e.preventDefault();
      const email=new FormData(e.currentTarget).get('email');
      void run(async () => setLink((await workspaceRequest<{link:string}>('team',{action:'invite',email})).link));
    }}><label className="field">E-mail do recrutador<input type="email" name="email" required maxLength={254}/></label><button disabled={busy}>Gerar ativação</button></form>
    {link && <label className="field">Link de ativação (24 horas)<input readOnly value={link} onFocus={e => e.currentTarget.select()}/></label>}
    <ul className="session-list">{members.map(member => <li key={member.id} className="workspace-inline">
      <span>{member.email} · {member.role==='administrator' ? 'Administrador' : member.active ? 'Recrutador' : 'Acesso revogado'}</span>
      {member.active && member.role==='recruiter' && <button className="secondary" disabled={busy} onClick={() => void run(async () => {
        await workspaceRequest('team',{action:'revoke',id:member.id}); await refresh();
      })}>Revogar acesso</button>}</li>)}</ul>
  </section>;
}

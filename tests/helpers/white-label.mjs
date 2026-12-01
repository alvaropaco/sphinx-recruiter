import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { randomBytes,randomUUID,createHash } from 'node:crypto';
import { request } from 'playwright';

export async function waitFor(check,seconds=20) {
  const end=Date.now()+seconds*1000;
  while (Date.now()<end) {
    const value=await check();
    if (value) return value;
    await delay(150);
  }
  throw new Error('Integration condition timed out.');
}
export const context = baseURL => request.newContext({ baseURL,extraHTTPHeaders:{ Origin:baseURL } });
export async function response(value,code=200) {
  const result=await value;
  assert.equal(result.status(),code,result.ok() ? '' : (await result.text()));
  return result;
}
export async function json(value,code=200) { return (await response(value,code)).json(); }
export function admin(ctx,route,data,code=200) {
  return json(data===undefined ? ctx.get('/api/admin/'+route) : ctx.post('/api/admin/'+route,{data}),code);
}
export function candidate(ctx,invite,action,fields={},code=200) {
  return json(ctx.post('/api/interview',{data:{invite,action,...fields}}),code);
}
export const tokenFrom = link => new URL(link).hash.slice(1);
export async function seedActivation(owner,company,email) {
  const token=randomBytes(32).toString('base64url');
  const digest=createHash('sha256').update(token).digest('hex');
  await owner.query(`INSERT INTO recruiting_activations(digest,company_id,email,role,expires_at)
    VALUES($1,$2,$3,'administrator',now()+interval '1 hour')`,[digest,company,email]);
  return token;
}
export function vacancy(title,modes,seconds=60) {
  const id=randomUUID();
  return { title,description:'Atender clientes, documentar e priorizar solicitações de suporte técnico.',
    criteria:[{id,label:'Atendimento e documentação'}],
    questions:modes.map((mode,index) => ({ id:randomUUID(),label:'Etapa de teste '+(index+1),
      prompt:'Descreva a decisão profissional número '+(index+1)+'.',source:'authored',mode,seconds,criteria:[id] })),
  };
}

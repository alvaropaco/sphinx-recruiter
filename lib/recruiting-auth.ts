import { randomBytes, scrypt as derive, timingSafeEqual } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { db, identityDb, LEGACY_COMPANY, transaction, withCompany } from './db';
import { configuration } from './config';
import { cookie, hash, HttpError, isAdmin, json, token, tokenPattern } from './security';

export const RECRUITING_COOKIE = 'sphinx_recruiting';
export const COMPANY_COOKIE = 'sphinx_company';
export const emailSchema = z.email().max(254).transform(value => value.toLowerCase());
const uuid = z.uuid();
type Role = 'administrator' | 'recruiter';
export type CompanyMembership = { id: string; slug: string; name: string; role: Role };
export type Principal = { id: string; company: CompanyMembership; memberships: CompanyMembership[] };

function derivePassword(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => derive(password, salt, 64, { N: 65536, r: 8, p: 1, maxmem: 96 * 1024 * 1024 },
    (error, key) => error ? reject(error) : resolve(key)));
}

async function passwordDigest(password: string) {
  const salt = randomBytes(16);
  return 's1.' + salt.toString('hex') + '.' + (await derivePassword(password, salt)).toString('hex');
}

async function verify(password: string, digest?: string) {
  const parsed = /^s1\.([a-f0-9]{32})\.([a-f0-9]{128})$/.exec(digest || '');
  const key = await derivePassword(password, parsed ? Buffer.from(parsed[1], 'hex') : Buffer.alloc(16));
  return !!parsed && timingSafeEqual(key, Buffer.from(parsed[2], 'hex'));
}

async function accountFor(request: NextRequest) {
  const secret = request.cookies.get(RECRUITING_COOKIE)?.value || '';
  if (!tokenPattern.test(secret)) return null;
  const { rows: [account] } = await identityDb().query<{ id: string; email: string }>(
    `SELECT a.id,a.email FROM recruiting_sessions s JOIN recruiting_accounts a ON a.id=s.account_id
     WHERE s.digest=$1 AND s.revoked_at IS NULL AND s.expires_at>now() AND a.active`, [hash(secret)]);
  return account ?? null;
}

export async function principal(request: NextRequest, administrator = false): Promise<Principal> {
  const account = await accountFor(request);
  if (!account) {
    if (configuration().mock && process.env.ENABLE_LEGACY_TEST_LOGIN === 'true' && isAdmin(request)) {
      const company: CompanyMembership = { id: LEGACY_COMPANY, slug: '0xai', name: '0xAI Career vetting system', role: 'administrator' };
      return { id: '', company, memberships: [company] };
    }
    throw new HttpError(401, 'login');
  }
  const { rows: memberships } = await identityDb().query<CompanyMembership>('SELECT * FROM sphinx_memberships($1)', [account.id]);
  const selected = request.cookies.get(COMPANY_COOKIE)?.value;
  const company = selected ? memberships.find(item => item.id === selected) : memberships[0];
  if (!company) throw new HttpError(403, 'empresa_indisponivel');
  if (administrator && company.role !== 'administrator') throw new HttpError(403, 'permissao');
  return { id: account.id, company, memberships };
}

export async function recruitingLogin(input: unknown) {
  const parsed = z.object({ email: emailSchema, password: z.string().min(1).max(512) }).safeParse(input);
  if (!parsed.success) throw new HttpError(400, 'dados_invalidos');
  const { email, password } = parsed.data;
  const bucket = hash('account:' + email);
  await withCompany(LEGACY_COMPANY, () => transaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock(914652)');
    await client.query("DELETE FROM login_failures WHERE created_at<now()-interval '10 minutes'");
    const { rows: [counts] } = await client.query(
      'SELECT count(*)::int AS total,count(*) FILTER (WHERE bucket=$1)::int AS personal FROM login_failures', [bucket]);
    if (counts.total >= 60 || counts.personal >= 10) throw new HttpError(429, 'muitas_tentativas');
    await client.query('INSERT INTO login_failures(bucket) VALUES ($1)', [bucket]);
  }));
  const { rows: [account] } = await identityDb().query<{ id: string; password_digest: string; active: boolean }>(
    'SELECT id,password_digest,active FROM recruiting_accounts WHERE email=$1', [email]);
  if (!(await verify(password, account?.password_digest)) || !account?.active) throw new HttpError(401, 'credenciais');
  await identityDb().query('DELETE FROM login_failures WHERE bucket=$1', [bucket]);
  return issueSession(account.id);
}

async function issueSession(id: string, company?: string) {
  const secret = token();
  await identityDb().query("INSERT INTO recruiting_sessions(digest,account_id,expires_at) VALUES ($1,$2,now()+interval '8 hours')", [hash(secret), id]);
  const response = json({ ok: true });
  response.cookies.set(RECRUITING_COOKIE, secret, cookie(8 * 3600));
  response.cookies.set(COMPANY_COOKIE, company ?? '', cookie(company ? 8 * 3600 : 0));
  return response;
}

export async function activate(request: NextRequest, input: unknown) {
  const parsed = z.object({ token: z.string().regex(tokenPattern), password: z.string().min(12).max(512).optional() }).safeParse(input);
  if (!parsed.success) throw new HttpError(422, 'dados_invalidos');
  const digest = hash(parsed.data.token);
  const account = await accountFor(request);
  const { rows: [pending] } = await identityDb().query('SELECT company_id FROM recruiting_activations WHERE digest=$1 AND consumed_at IS NULL AND expires_at>now()', [digest]);
  if (!pending) throw new HttpError(404, 'ativacao_indisponivel');
  const password = parsed.data.password;
  const activated = await withCompany(pending.company_id, () => transaction(async client => {
    const { rows: [activation] } = await client.query(
      'SELECT company_id,email,role FROM recruiting_activations WHERE digest=$1 AND consumed_at IS NULL AND expires_at>now() FOR UPDATE', [digest]);
    if (!activation) throw new HttpError(404, 'ativacao_indisponivel');
    const { rows: [prior] } = await client.query('SELECT id FROM recruiting_accounts WHERE email=$1', [activation.email]);
    let id = prior?.id as string | undefined;
    if (id) {
      if (account?.id !== id) throw new HttpError(409, 'entre_para_ativar');
    } else {
      if (!password) throw new HttpError(422, 'dados_invalidos');
      const { rows: [created] } = await client.query('INSERT INTO recruiting_accounts(email,password_digest) VALUES ($1,$2) ON CONFLICT(email) DO NOTHING RETURNING id',
        [activation.email, await passwordDigest(password)]);
      if (!created) throw new HttpError(409, 'entre_para_ativar');
      id = created.id as string;
    }
    await client.query(`INSERT INTO company_memberships(company_id,account_id,role) VALUES ($1,$2,$3)
      ON CONFLICT(company_id,account_id) DO UPDATE SET active=true,updated_at=now(),
      role=CASE WHEN company_memberships.role='administrator' THEN 'administrator' ELSE excluded.role END`,
    [activation.company_id, id, activation.role]);
    await client.query('UPDATE recruiting_activations SET consumed_at=now() WHERE digest=$1', [digest]);
    return { id, company: activation.company_id as string };
  }));
  return issueSession(activated.id, activated.company);
}

export async function selectCompany(request: NextRequest, input: unknown) {
  const account = await accountFor(request);
  if (!account) throw new HttpError(401, 'login');
  const result = z.object({ id: uuid }).safeParse(input);
  if (!result.success) throw new HttpError(422, 'dados_invalidos');
  const { rows } = await identityDb().query('SELECT id FROM sphinx_memberships($1) WHERE id=$2', [account.id, result.data.id]);
  if (!rows.length) throw new HttpError(404, 'empresa_indisponivel');
  const response = json({ ok: true });
  response.cookies.set(COMPANY_COOKIE, result.data.id, cookie(8 * 3600));
  return response;
}

export async function revokeSession(request: NextRequest) {
  const secret = request.cookies.get(RECRUITING_COOKIE)?.value || '';
  if (tokenPattern.test(secret)) await identityDb().query('UPDATE recruiting_sessions SET revoked_at=now() WHERE digest=$1', [hash(secret)]);
  const response = json({ ok: true });
  for (const key of [RECRUITING_COOKIE, COMPANY_COOKIE, 'sphinx_admin']) response.cookies.set(key, '', cookie(0));
  return response;
}

export async function team() {
  return (await db().query(`SELECT a.id,a.email,m.role,m.active FROM company_memberships m
    JOIN recruiting_accounts a ON a.id=m.account_id ORDER BY a.email`)).rows;
}

export async function changeTeam(member: Principal, input: unknown) {
  const parsed = z.discriminatedUnion('action', [
    z.object({ action: z.literal('invite'), email: emailSchema }),
    z.object({ action: z.literal('revoke'), id: uuid }),
  ]).safeParse(input);
  if (!parsed.success) throw new HttpError(422, 'dados_invalidos');
  const data = parsed.data;
  if (data.action === 'revoke') {
    const updated = await transaction(async client => {
      const { rows: [row] } = await client.query(`UPDATE company_memberships SET active=false,updated_at=now()
        WHERE account_id=$1 AND role='recruiter' RETURNING account_id`, [data.id]);
      if (!row) return false;
      await client.query(`UPDATE recruiting_activations SET consumed_at=now() WHERE company_id=$1 AND consumed_at IS NULL
        AND email=(SELECT email FROM recruiting_accounts WHERE id=$2)`, [member.company.id, data.id]);
      return true;
    });
    if (!updated) throw new HttpError(404, 'membro_indisponivel');
    return json({ ok: true });
  }
  const secret = token();
  await transaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,272819))', [member.company.id + ':' + data.email]);
    await client.query('UPDATE recruiting_activations SET consumed_at=now() WHERE company_id=$1 AND email=$2 AND consumed_at IS NULL', [member.company.id, data.email]);
    await client.query(`INSERT INTO recruiting_activations(digest,company_id,email,role,expires_at)
      VALUES ($1,$2,$3,'recruiter',now()+interval '24 hours')`, [hash(secret), member.company.id, data.email]);
  });
  return json({ link: configuration().origin + '/admin#activate=' + secret }, 201);
}

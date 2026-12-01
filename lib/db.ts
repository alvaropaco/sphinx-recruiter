import { AsyncLocalStorage } from 'node:async_hooks';
import { Pool, type PoolClient, type QueryResultRow } from 'pg';

const shared = globalThis as typeof globalThis & { interviewPool?: Pool };
const company = new AsyncLocalStorage<string>();
export const LEGACY_COMPANY = '00000000-0000-4000-8000-000000000001';

function pool() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL ausente');
  return shared.interviewPool ??= new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 12,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
  }).on('error', () => console.error('pool_postgres'));
}

export function withCompany<T>(id: string, work: () => T): T {
  return company.run(id, work);
}

export function companyId() {
  const id = company.getStore();
  if (!id) throw new Error('company_context');
  return id;
}

let validatedRole: Promise<void> | undefined;
export function requireRuntimeRole() {
  validatedRole ??= pool().query(`SELECT rolsuper,rolbypassrls,
    pg_has_role(current_user,'sphinx_runtime','member') AS allowed,
    pg_has_role(current_user,(SELECT relowner FROM pg_class WHERE oid='interviews'::regclass),'member') AS owns_data
    FROM pg_roles WHERE rolname=current_user`).then(({ rows: [role] }) => {
    if (!role?.allowed || role.rolsuper || role.rolbypassrls || role.owns_data) throw new Error('database_runtime_role');
  }).catch(error => { validatedRole = undefined; throw error; });
  return validatedRole;
}

export async function inviteCompany(digest: string) {
  await requireRuntimeRole();
  const { rows: [row] } = await pool().query<{ id: string | null }>('SELECT sphinx_find_invite($1) AS id', [digest]);
  return row.id;
}

export async function workerCompanies() {
  await requireRuntimeRole();
  const { rows } = await pool().query<{ id: string }>('SELECT sphinx_company_ids() AS id');
  return rows.map(row => row.id);
}

export function identityDb() {
  return { async query<T extends QueryResultRow = QueryResultRow>(sql: string, values?: unknown[]) {
    await requireRuntimeRole();
    return pool().query<T>(sql,values);
  } };
}

export async function tryInterviewJob(id: string, work: () => Promise<void>) {
  await requireRuntimeRole();
  const client = await pool().connect();
  let locked = false;
  let discard = false;
  try {
    const { rows: [lock] } = await client.query('SELECT pg_try_advisory_lock(hashtextextended($1,1234501)) AS ok', [id]);
    locked = lock.ok;
    if (locked) await work();
  } finally {
    if (locked) {
      try { await client.query('SELECT pg_advisory_unlock(hashtextextended($1,1234501))', [id]); }
      catch { discard = true; }
    }
    client.release(discard);
  }
}

export function db() {
  return {
    query<T extends QueryResultRow = QueryResultRow>(sql: string, values?: unknown[]) {
      return transaction(client => client.query<T>(sql, values));
    },
  };
}

export async function transaction<T>(work: (client: PoolClient) => Promise<T>) {
  const scope = companyId();
  await requireRuntimeRole();
  const client = await pool().connect();
  let discard = false;
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('sphinx.company_id',$1,true)", [scope]);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => { discard = true; });
    throw error;
  } finally {
    client.release(discard);
  }
}

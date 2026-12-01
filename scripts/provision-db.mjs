import pg from 'pg';

const { MIGRATION_DATABASE_URL, APP_DATABASE_PASSWORD } = process.env;
if (!MIGRATION_DATABASE_URL || !/^[a-f0-9]{32,128}$/.test(APP_DATABASE_PASSWORD || '')) {
  throw new Error('Defina MIGRATION_DATABASE_URL e APP_DATABASE_PASSWORD em hexadecimal.');
}
const client = new pg.Client({ connectionString: MIGRATION_DATABASE_URL });
await client.connect();
try {
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(914653)');
  const { rowCount } = await client.query("SELECT 1 FROM pg_roles WHERE rolname='sphinx_app'");
  if (!rowCount) await client.query('CREATE ROLE sphinx_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE');
  await client.query('ALTER ROLE sphinx_app NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE LOGIN PASSWORD ' + client.escapeLiteral(APP_DATABASE_PASSWORD));
  await client.query('GRANT sphinx_runtime TO sphinx_app');
  await client.query('COMMIT');
} catch {
  await client.query('ROLLBACK');
  throw new Error('Falha ao provisionar a credencial de execução.');
} finally {
  await client.end();
}

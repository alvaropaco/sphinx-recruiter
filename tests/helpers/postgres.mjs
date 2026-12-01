import { readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

export async function applyLegacyMigrations(client) {
  const directory = new URL('../../db/migrations/', import.meta.url);
  await client.query('CREATE TABLE schema_migrations(name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
  for (const name of (await readdir(directory)).filter(name => /^00[1-7]_/.test(name)).sort()) {
    const sql = await readFile(new URL(name, directory), 'utf8');
    await client.query(sql);
    await client.query('INSERT INTO schema_migrations(name,checksum) VALUES ($1,$2)', [name, createHash('sha256').update(sql).digest('hex')]);
  }
}

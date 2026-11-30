import { db } from './db';
import { hash, HttpError } from './security';

export async function resolveInvite(secret: string, browser: string) {
  const original = hash(secret);
  const derived = hash('public-interview-v1:' + original + ':' + hash(browser));
  const existing = await db().query('SELECT 1 FROM interviews WHERE invite_hash=$1', [derived]);
  if (existing.rowCount) return derived;

  const { rows: [invite] } = await db().query(
    'SELECT id,label,profile,job_description,expires_at FROM public_invites WHERE invite_hash=$1', [original]);
  if (!invite) return original;
  if (invite.expires_at && invite.expires_at.getTime() <= Date.now()) {
    throw new HttpError(410, 'convite_expirado');
  }
  await db().query(
    `INSERT INTO interviews(candidate_name,profile,invite_hash,expires_at,public_invite_id,job_description,flow_version)
     VALUES ($1,$2,$3,$4,$5,$6,CASE WHEN $6 <> '' THEN 2 ELSE 1 END) ON CONFLICT (invite_hash) DO NOTHING`,
    [invite.label, invite.profile, derived, invite.expires_at, invite.id, invite.job_description]);
  return derived;
}

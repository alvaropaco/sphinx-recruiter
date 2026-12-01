import { db, transaction, tryInterviewJob } from './db';
import { HttpError } from './security';
import { deleteProviderConversation } from './voice-provider';

export async function requestDeletion(id: string) {
  const { rowCount } = await db().query(`UPDATE interviews SET deleted_at=coalesce(deleted_at,now())
    WHERE company_id=sphinx_company() AND id=$1`, [id]);
  if (!rowCount) throw new HttpError(404, 'sessao_indisponivel');
}

async function purgeInterviews() {
  await transaction(async client => {
    const { rows } = await client.query<{ id: string }>(`SELECT id FROM interviews WHERE company_id=sphinx_company()
      AND (deleted_at IS NOT NULL OR retain_until<=now()) ORDER BY coalesce(deleted_at,retain_until) LIMIT 10 FOR UPDATE SKIP LOCKED`);
    for (const interview of rows) {
      await client.query('INSERT INTO interview_tombstones(interview_id) VALUES ($1) ON CONFLICT DO NOTHING', [interview.id]);
      await client.query(`INSERT INTO provider_deletions(company_id,interview_id,provider_id)
        SELECT company_id,interview_id,id FROM provider_conversations WHERE company_id=sphinx_company()
        AND interview_id=$1 ON CONFLICT DO NOTHING`, [interview.id]);
      await client.query('DELETE FROM interviews WHERE company_id=sphinx_company() AND id=$1', [interview.id]);
    }
  });
}

export async function processRetention(removeConversation = deleteProviderConversation) {
  await purgeInterviews();
  const { rows } = await db().query<{ provider_id: string }>(`SELECT provider_id FROM provider_deletions
    WHERE company_id=sphinx_company() AND next_attempt<=now() ORDER BY next_attempt LIMIT 3`);
  for (const { provider_id } of rows) await tryInterviewJob('delete:' + provider_id, async () => {
    const check = await db().query('SELECT 1 FROM provider_deletions WHERE company_id=sphinx_company() AND provider_id=$1 AND next_attempt<=now()', [provider_id]);
    if (!check.rowCount) return;
    try {
      await removeConversation(provider_id);
      await db().query('DELETE FROM provider_deletions WHERE company_id=sphinx_company() AND provider_id=$1', [provider_id]);
    } catch {
      await db().query(`UPDATE provider_deletions SET attempts=attempts+1,
        next_attempt=now()+make_interval(secs=>least(3600,30*(attempts+1))) WHERE company_id=sphinx_company() AND provider_id=$1`, [provider_id]);
    }
  });
}

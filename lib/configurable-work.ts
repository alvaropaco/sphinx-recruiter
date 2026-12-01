import { db, transaction } from './db';
import { ProviderError, transcribe } from './providers';
import { assessVacancy } from './job-providers';
import type { Snapshot } from './configurable-interviews';
import { wave } from './wave';

type Job = { id: string; interview_id: string; kind: 'transcribe' | 'assess'; stage: number; lease_id: string; attempts: number };
type TurnWork = { configurable_turn: string; stage: number; question: string; response: string | null; answer_state: string };
async function claimJob() {
  return transaction(async client => {
    const { rows: [job] } = await client.query<Job>(`WITH ready AS (
      SELECT j.id FROM interview_jobs j JOIN interviews i ON i.company_id=j.company_id AND i.id=j.interview_id
      WHERE j.company_id=sphinx_company() AND j.available_at<=now() AND j.result IS NULL
      AND (j.lease_until IS NULL OR j.lease_until<=now()) AND i.deleted_at IS NULL
      AND (i.retain_until IS NULL OR i.retain_until>now())
      AND (j.kind='transcribe' OR NOT EXISTS (
        SELECT 1 FROM interview_jobs t WHERE t.company_id=j.company_id AND t.interview_id=j.interview_id
        AND t.kind='transcribe' AND t.result IS NULL))
      ORDER BY j.available_at,j.stage LIMIT 1 FOR UPDATE OF j SKIP LOCKED)
      UPDATE interview_jobs j SET lease_until=now()+interval '90 seconds',lease_id=gen_random_uuid(),attempts=attempts+1
      FROM ready WHERE j.id=ready.id RETURNING j.id,j.interview_id,j.kind,j.stage,j.lease_id,j.attempts`);
    return job;
  });
}

async function workResult(job: Job, snapshot: Snapshot, transcriber: typeof transcribe) {
  if (job.kind === 'transcribe') {
    const { rows: [recording] } = await db().query<{ audio: Buffer | null }>(
      `SELECT string_agg(bytes,''::bytea ORDER BY part_offset,part) AS audio FROM recorded_audio_chunks
       WHERE company_id=sphinx_company() AND interview_id=$1 AND stage=$2`, [job.interview_id, job.stage]);
    return { response: recording.audio ? await transcriber(wave(recording.audio, 16000), job.stage) : '' };
  }
  const { rows } = await db().query<TurnWork>(`SELECT configurable_turn,stage,question,response,answer_state FROM turns
    WHERE company_id=sphinx_company() AND interview_id=$1 ORDER BY stage`, [job.interview_id]);
  return { assessment: await assessVacancy(snapshot.definition.description, snapshot.definition.criteria, rows.map(row => {
    const definition = snapshot.definition.questions[row.stage - 1];
    return { id: row.configurable_turn, question: row.question, response: row.response || '',
      state: row.answer_state, criteria: definition.criteria, solution: snapshot.riddles?.[definition.id]?.answer };
  })) };
}

async function processJob(job: Job, transcriber: typeof transcribe) {
  let result: Awaited<ReturnType<typeof workResult>> | undefined;
  try {
    const { rows: [interview] } = await db().query<{ snapshot: Snapshot }>(`SELECT snapshot FROM interviews
      WHERE company_id=sphinx_company() AND id=$1 AND deleted_at IS NULL AND (retain_until IS NULL OR retain_until>now())`, [job.interview_id]);
    if (!interview) return;
    result = await workResult(job, interview.snapshot, transcriber);
  } catch (error) {
    console.error(job.kind === 'transcribe' ? 'configurable_stt_retry' : 'configurable_assessment_retry',
      error instanceof ProviderError ? error.failure ?? 'provider_error' : 'internal_error');
  }
  await transaction(async client => {
    const { rows } = await client.query(`SELECT id FROM interviews WHERE company_id=sphinx_company() AND id=$1
      AND deleted_at IS NULL AND (retain_until IS NULL OR retain_until>now()) FOR UPDATE`, [job.interview_id]);
    if (!rows.length) return;
    const settled = await client.query(`UPDATE interview_jobs SET lease_until=NULL,lease_id=NULL,available_at=now()+make_interval(secs=>5*attempts),
      result=CASE WHEN $3 THEN 'complete' WHEN attempts>=3 THEN 'failed' ELSE NULL END
      WHERE company_id=sphinx_company() AND id=$1 AND lease_id=$2 AND lease_until>now()`, [job.id, job.lease_id, !!result]);
    if (!settled.rowCount) return;
    if (job.kind === 'transcribe' && result?.response !== undefined) await client.query(`UPDATE turns SET response=$3,processed_at=now()
      WHERE company_id=sphinx_company() AND interview_id=$1 AND stage=$2`, [job.interview_id, job.stage, result.response]);
    if (job.kind === 'assess' && (result?.assessment || job.attempts >= 3)) await client.query(`UPDATE interviews
      SET evaluation=$2,assessment_status=$3 WHERE company_id=sphinx_company() AND id=$1`,
    [job.interview_id, result?.assessment ? JSON.stringify(result.assessment) : null, result?.assessment ? 'complete' : 'failed']);
  });
}

export async function processConfigurableJobs(transcriber = transcribe) {
  const job = await claimJob();
  if (job) await processJob(job, transcriber);
}

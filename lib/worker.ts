import type { PoolClient } from 'pg';
import { db, transaction } from './db';
import { availabilityLock, interviewScenario, isNewQuestion, recordEvent, UPLOAD_GRACE_SECONDS } from './interviews';
import { evaluateJob } from './job-providers';
import { getRiddle } from './riddles';
import { evaluate, findDecision, generateAnchor, ProviderError, transcribe } from './providers';
import type { Scenario } from './scenarios';
import type { Interview, Turn } from './rows';

export function wave(bytes: Buffer, sampleRate: number) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + bytes.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(bytes.length, 40);
  return Buffer.concat([header, bytes]);
}

async function oralResponse(client: PoolClient, turn: Turn, scenario: Scenario) {
  const key = [turn.interview_id, turn.stage];
  const { rows } = await client.query<{ segment: string; at: Date; rate: number; audio: Buffer }>(
    `SELECT segment,min(created_at) AS at,min(sample_rate) AS rate,string_agg(bytes,''::bytea ORDER BY part) AS audio
     FROM audio_chunks WHERE interview_id=$1 AND stage=$2 GROUP BY segment ORDER BY min(created_at)`, key);
  for (const segment of rows) {
    const result = await transcribe(wave(segment.audio, segment.rate), turn.stage, scenario);
    await client.query(
      `WITH saved AS (
         INSERT INTO audio_transcripts(interview_id,stage,segment,segment_time,transcript)
         VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING
       )
       DELETE FROM audio_chunks WHERE interview_id=$1 AND stage=$2 AND segment=$3`,
      [...key, segment.segment, segment.at, result]);
  }
  // Retained recordings provide an independent source if live recognition drops speech.
  // Each segment is transcribed once; the original audio remains available to reviewers.
  const recordings = await client.query<{ segment: string; at: Date; rate: number; audio: Buffer }>(
    `SELECT r.segment,min(r.created_at) AS at,min(r.sample_rate) AS rate,string_agg(r.bytes,''::bytea ORDER BY r.part) AS audio
     FROM recorded_audio_chunks r WHERE r.interview_id=$1 AND r.stage=$2
     AND NOT EXISTS (SELECT 1 FROM audio_transcripts t WHERE t.interview_id=r.interview_id AND t.stage=r.stage AND t.segment=r.segment)
     GROUP BY r.segment ORDER BY min(r.created_at)`, key);
  for (const segment of recordings.rows) {
    const result = await transcribe(wave(segment.audio, segment.rate), turn.stage, scenario);
    await client.query(`INSERT INTO audio_transcripts(interview_id,stage,segment,segment_time,transcript)
      VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`, [...key, segment.segment, segment.at, result]);
  }
  const { rows: [retained] } = await client.query<{ present: boolean }>(
    'SELECT EXISTS(SELECT 1 FROM recorded_audio_chunks WHERE interview_id=$1 AND stage=$2) AS present', key);
  const transcripts = await client.query<{ transcript: string }>(
    `SELECT transcript FROM (
       SELECT transcript, segment_time AS at, segment::text AS part FROM audio_transcripts WHERE interview_id=$1 AND stage=$2
       UNION ALL
       SELECT text AS transcript, created_at AS at, segment::text || ':' || lpad(event_id::text, 20, '0') AS part
       FROM live_transcripts WHERE interview_id=$1 AND stage=$2 AND role='user' AND NOT $3
     ) entries ORDER BY at, part`, [...key, retained.present]);
  const response = transcripts.rows.map(row => row.transcript).filter(Boolean).join(' ').slice(0, 24000);
  if (!response) await recordEvent(client, turn.interview_id, turn.stage, 'sem_transcricao');
  return response;
}

async function followup(interview: Interview, scenario: Scenario, priorTurns: Turn[]) {
  const prior = { meeting: priorTurns[0].response || '', slack: priorTurns[1].response || '' };
  let anchor;
  try {
    anchor = await generateAnchor(prior, scenario);
  } catch {
    await recordEvent(db(), interview.id, 3, 'adaptacao_indisponivel');
    anchor = findDecision(prior);
  }
  const source = anchor.source === 'meeting' ? 'Na reunião' : 'No Slack';
  const quoted = anchor.quote.replace(/[\r\n\t]+/g, ' ');
  const prefix = anchor.source === 'fact' ? scenario.anchor : `${source}, você disse “${quoted}”.`;
  await transaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock($1)', [availabilityLock]);
    const proposals = [
      [prefix, scenario.change, scenario.followup].join(' '),
      [scenario.change, prefix, scenario.followup].join(' '),
    ];
    let question;
    for (const proposal of proposals) {
      if (await isNewQuestion(client, proposal)) { question = proposal; break; }
    }
    if (!question) throw new Error('pergunta_similar');
    await client.query(
      `INSERT INTO turns (interview_id,stage,question,reference_source,reference_quote)
       VALUES ($1,3,$2,$3,$4)`, [interview.id, question, anchor.source, anchor.quote || scenario.anchor]);
    await client.query('UPDATE turns SET processed_at=now() WHERE interview_id=$1 AND stage=2', [interview.id]);
    await client.query('UPDATE interviews SET stage=3,job_failures=0,next_attempt=now() WHERE id=$1', [interview.id]);
  });
}

async function processInterview(client: PoolClient, id: string) {
  const { rows: [interview] } = await client.query<Interview>(
    "SELECT * FROM interviews WHERE id=$1 AND status='active' AND next_attempt<=now()", [id]);
  if (!interview) return;
  const { rows: turns } = await client.query<Turn>(
    'SELECT * FROM turns WHERE interview_id=$1 ORDER BY stage', [id]);
  const turn = turns.find(item => item.stage === interview.stage);
  if (!turn?.submitted_at || turn.processed_at) return;
  const scenario = interviewScenario(interview);
  try {
    if (turn.response === null) {
      turn.response = turn.stage === 2 ? turn.draft : await oralResponse(client, turn, scenario);
      await client.query('UPDATE turns SET response=$3 WHERE interview_id=$1 AND stage=$2', [id, turn.stage, turn.response]);
    }
    if (turn.stage === 2) {
      await followup(interview, scenario, turns);
      return;
    }
    const finalStage = interview.flow_version === 2 ? 5 : 3;
    const evaluation = turn.stage === finalStage
      ? interview.flow_version === 2
        ? await evaluateJob(turns.map(item => item.response || ''), scenario, turns.map(item => item.question), interview.job_description, getRiddle(interview.riddle_id)?.answer || '')
        : await evaluate(turns.map(item => item.response || ''), scenario, turns.map(item => item.question))
      : null;
    await transaction(async update => {
      await update.query('UPDATE turns SET processed_at=now() WHERE interview_id=$1 AND stage=$2', [id, turn.stage]);
      if (evaluation) {
        await update.query(
          "UPDATE interviews SET status='completed',evaluation=$2,completed_at=now(),job_failures=0 WHERE id=$1",
          [id, JSON.stringify(evaluation)]);
      } else {
        await update.query('UPDATE interviews SET stage=$2,job_failures=0,next_attempt=now() WHERE id=$1', [id, turn.stage + 1]);
      }
    });
  } catch (error) {
    const code = error instanceof ProviderError ? (error.provider === 'stt' ? 'transcricao' : 'avaliacao')
      : error instanceof Error && error.message === 'pergunta_similar' ? 'banco_esgotado' : 'processamento';
    await recordEvent(client, id, turn.stage, code);
    await client.query(
      `UPDATE interviews SET job_failures=job_failures+1,next_attempt=now()+make_interval(secs=>5*(job_failures+1)),
        status=CASE WHEN job_failures>=2 OR $2='banco_esgotado' THEN 'failed' ELSE status END WHERE id=$1`, [id, code]);
  }
}

const globalWorker = globalThis as typeof globalThis & { sphinxWorker?: boolean };

export function startWorker() {
  if (!process.env.DATABASE_URL || globalWorker.sphinxWorker) return;
  globalWorker.sphinxWorker = true;
  let running = false;
  async function tick() {
    if (running) return;
    running = true;
    try {
      await db().query(
        `UPDATE turns SET submitted_at=clock_timestamp(), completion_reason='timeout'
         WHERE submitted_at IS NULL AND deadline+make_interval(secs=>$1)<=clock_timestamp()`,
        [UPLOAD_GRACE_SECONDS]);
      const { rows } = await db().query<{ id: string }>(
        `SELECT i.id FROM interviews i JOIN turns t ON t.interview_id=i.id AND t.stage=i.stage
         WHERE i.status='active' AND i.next_attempt<=now() AND t.submitted_at IS NOT NULL AND t.processed_at IS NULL
         ORDER BY i.next_attempt LIMIT 3`);
      await Promise.all(rows.map(async ({ id }) => {
        const connection = await db().connect();
        let acquired = false;
        let destroy = false;
        try {
          const { rows: [lock] } = await connection.query('SELECT pg_try_advisory_lock(hashtextextended($1,1234501)) AS ok', [id]);
          acquired = lock.ok;
          if (acquired) await processInterview(connection, id);
        } finally {
          if (acquired) {
            try { await connection.query('SELECT pg_advisory_unlock(hashtextextended($1,1234501))', [id]); }
            catch { destroy = true; }
          }
          connection.release(destroy);
        }
      }));
    } catch {
      console.error('worker_indisponivel');
    } finally {
      running = false;
    }
  }
  void tick();
  setInterval(() => void tick(), 1500).unref();
}

import { remainingRiddles, remainingScenarios } from './interviews';
import { getRiddle } from './riddles';
import { db } from './db';
import type { Snapshot } from './configurable-interviews';
import { HttpError } from './security';
import { wave } from './wave';

export async function reviewable(id: string) {
  const { rows: [row] } = await db().query<{ flow_version: number; snapshot: Snapshot | null }>(`SELECT flow_version,snapshot
    FROM interviews WHERE company_id=sphinx_company() AND id=$1 AND deleted_at IS NULL AND (retain_until IS NULL OR retain_until>now())`, [id]);
  if (!row) throw new HttpError(404, 'sessao_indisponivel');
  return row;
}

export async function interviewAudio(id: string, stage: number, segment: string, flow: number) {
  const { rows: [recording] } = await db().query<{ rate: number; audio: Buffer }>(
    `SELECT min(a.sample_rate) AS rate,string_agg(a.bytes,''::bytea ORDER BY a.part_offset,a.part) AS audio
     FROM recorded_audio_chunks a JOIN interviews i ON i.company_id=a.company_id AND i.id=a.interview_id
     WHERE a.company_id=sphinx_company() AND a.interview_id=$1 AND a.stage=$2
       AND ($3::uuid IS NULL OR a.segment=$3) AND i.deleted_at IS NULL AND (i.retain_until IS NULL OR i.retain_until>now())
     HAVING count(*)>0`, [id, stage, flow === 3 ? null : segment]);
  if (!recording) throw new HttpError(404, 'audio_indisponivel');
  return wave(recording.audio, recording.rate);
}

export async function saveHumanReview(id: string, reviewer: string, disposition: string, notes: string) {
  const { rowCount } = await db().query(`INSERT INTO human_reviews(interview_id,reviewer_id,disposition,notes)
    SELECT i.id,$2,$3,$4 FROM interviews i JOIN company_memberships m ON m.company_id=i.company_id
    WHERE i.company_id=sphinx_company() AND i.id=$1 AND m.account_id=$2 AND m.active AND i.flow_version=3
    AND i.status='completed' AND i.deleted_at IS NULL AND (i.retain_until IS NULL OR i.retain_until>now())`, [id, reviewer, disposition, notes]);
  if (!rowCount) throw new HttpError(404, 'sessao_indisponivel');
}

export async function listInterviews() {
  const [results, remaining, riddlesRemaining, links] = await Promise.all([
    db().query(`SELECT id,candidate_name,status,stage,expires_at,created_at,completed_at,
       EXISTS(SELECT 1 FROM technical_events e WHERE e.interview_id=i.id AND code='banco_esgotado') AS bank_issue
       FROM interviews i WHERE i.company_id=sphinx_company() AND i.deleted_at IS NULL AND (i.retain_until IS NULL OR i.retain_until>now()) ORDER BY created_at DESC`),
    remainingScenarios(),
    remainingRiddles(),
    db().query('SELECT id,label,created_at,expires_at FROM public_invites WHERE company_id=sphinx_company() ORDER BY created_at DESC'),
  ]);
  return { interviews: results.rows, remaining, riddlesRemaining, links: links.rows };
}

export async function interviewDetail(id: string) {
  const resource = await reviewable(id);
  const [details, turns, events, agentMessages, recordings, decision] = await Promise.all([
    db().query(`SELECT id,candidate_name,candidate_email,profile,job_description,flow_version,riddle_id,stage,status,created_at,expires_at,completed_at,evaluation,assessment_status,reviewer_scores,reviewer_notes,
      invite_secret IS NOT NULL AND (expires_at IS NULL OR expires_at>now()) AS can_share FROM interviews WHERE company_id=sphinx_company() AND id=$1 AND deleted_at IS NULL AND (retain_until IS NULL OR retain_until>now())`, [id]),
    db().query(`SELECT stage,question,messages,meeting_script,opened_at,deadline,submitted_at,completion_reason,
      reference_source,reference_quote,response,draft,answer_state,configurable_turn FROM turns WHERE interview_id=$1 ORDER BY stage`, [id]),
    db().query('SELECT stage,code,attempts,last_seen FROM technical_events WHERE interview_id=$1 ORDER BY last_seen DESC', [id]),
    db().query("SELECT stage,text FROM live_transcripts WHERE interview_id=$1 AND role='agent' ORDER BY created_at,segment,event_id", [id]),
    db().query('SELECT stage,segment,min(created_at) AS started_at FROM recorded_audio_chunks WHERE interview_id=$1 GROUP BY stage,segment ORDER BY min(created_at)', [id]),
    db().query('SELECT disposition,notes,created_at FROM human_reviews WHERE company_id=sphinx_company() AND interview_id=$1 ORDER BY created_at DESC LIMIT 1', [id]),
  ]);
  if (!details.rowCount) throw new HttpError(404, 'sessao_indisponivel');
  return { ...details.rows[0], riddle_solution: getRiddle(details.rows[0].riddle_id)?.answer || null, definition: resource.snapshot ? { criteria: resource.snapshot.definition.criteria, questions: resource.snapshot.definition.questions.map(q => ({ id:q.id, label:q.label,mode:q.mode,seconds:q.seconds })) } : null, decision: decision.rows[0] || null, turns: turns.rows, events: events.rows, agent_messages: agentMessages.rows, recordings: recordings.rows };
}

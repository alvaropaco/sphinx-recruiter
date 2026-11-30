import type { PoolClient } from 'pg';
import { randomInt } from 'node:crypto';
import { configuration } from './config';
import { db, transaction } from './db';
import { generateQuestions, ProviderError, synthesize } from './providers';
import { generateJobScenario } from './job-providers';
import { riddles } from './riddles';
import { getScenario, rankedScenarios, scenarios, type Scenario } from './scenarios';
import { hash, HttpError } from './security';
import { INTRO, JOB_INTRO, TURN_SECONDS, type CandidateState } from './shared';
import type { Interview, Turn } from './rows';

export const UPLOAD_GRACE_SECONDS = 25;
export const availabilityLock = 968751;
export const scenarioSignature = (scenario: Scenario) =>
  hash(JSON.stringify(scenario.facts.map(fact => fact.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim())));

export async function recordEvent(client: PoolClient | ReturnType<typeof db>, id: string, stage: number, code: string) {
  await client.query(
    `INSERT INTO technical_events (interview_id, stage, code) VALUES ($1,$2,$3)
     ON CONFLICT (interview_id,stage,code) DO UPDATE SET attempts=technical_events.attempts+1, last_seen=now()`,
    [id, stage, code]);
}

export async function isNewQuestion(client: PoolClient, question: string) {
  const { rowCount } = await client.query(
    `SELECT 1 FROM turns WHERE normalized_question = normalize_question($1)
        OR (normalized_question % normalize_question($1) AND similarity(normalized_question,normalize_question($1)) >= 0.64)
      LIMIT 1`, [question]);
  return rowCount === 0;
}

export async function guideFor(inviteHash: string, browserHash: string, client: PoolClient | ReturnType<typeof db> = db(), lock = false) {
  const { rows: [interview] } = await client.query<Interview>(
    'SELECT * FROM interviews WHERE invite_hash=$1' + (lock ? ' FOR UPDATE' : ''), [inviteHash]);
  if (!interview || (interview.browser_hash && interview.browser_hash !== browserHash)) {
    throw new HttpError(404, 'convite_indisponivel');
  }
  return interview;
}

export async function currentTurn(client: PoolClient | ReturnType<typeof db>, interview: Interview, lock = false) {
  const { rows: [turn] } = await client.query<Turn>(
    'SELECT * FROM turns WHERE interview_id=$1 AND stage=$2' + (lock ? ' FOR UPDATE' : ''),
    [interview.id, interview.stage]);
  if (!turn) throw new HttpError(409, 'etapa_indisponivel');
  return turn;
}

async function conflictsWithBank(client: PoolClient, scenario: Scenario, questions: string[]) {
  const templates = scenarios.filter(item => item.id !== scenario.id)
    .flatMap(item => [item.opening, item.slack, [item.anchor, item.change, item.followup].join(' ')]);
  const { rows: [check] } = await client.query(
    `SELECT EXISTS (
       SELECT 1 FROM unnest($1::text[]) AS proposed(question)
       CROSS JOIN unnest($2::text[]) AS reserved(question)
       WHERE similarity(normalize_question(proposed.question),normalize_question(reserved.question)) >= 0.64
     ) AS conflict`, [questions, templates]);
  return check.conflict;
}

async function takenScenarios(client: PoolClient | ReturnType<typeof db>) {
  const { rows } = await client.query<{ scenario_signature: string }>(
    'SELECT scenario_signature FROM interviews WHERE scenario_signature IS NOT NULL');
  return new Set(rows.map(row => row.scenario_signature));
}

export async function remainingScenarios() {
  const taken = await takenScenarios(db());
  return scenarios.filter(scenario => !taken.has(scenarioSignature(scenario))).length;
}

export function interviewScenario(interview: Interview) {
  if (interview.flow_version === 2 && interview.scenario_data) return interview.scenario_data;
  return getScenario(interview.scenario_id);
}

export async function remainingRiddles(client: PoolClient | ReturnType<typeof db> = db()) {
  const { rows } = await client.query<{ riddle_id: number }>('SELECT riddle_id FROM interviews WHERE riddle_id IS NOT NULL');
  const used = new Set(rows.map(row => row.riddle_id));
  return riddles.filter(riddle => !used.has(riddle.id)).length;
}

export async function state(inviteHash: string, browserHash: string): Promise<CandidateState> {
  const snapshot = { mock: configuration().mock, now: Date.now() };
  const interview = await guideFor(inviteHash, browserHash);
  if (interview.status === 'pending') {
    if (interview.expires_at && interview.expires_at.getTime() <= snapshot.now) return { ...snapshot, status: 'expired' };
    const remaining = interview.flow_version === 2 ? await remainingRiddles() : await remainingScenarios();
    return { ...snapshot, status: remaining ? 'pending' : 'empty', totalStages: interview.flow_version === 2 ? 5 : 3 };
  }
  if (interview.status !== 'active') return { ...snapshot, id: interview.id, status: interview.status };
  const turn = await currentTurn(db(), interview);
  return {
    ...snapshot, id: interview.id, status: 'active', stage: interview.stage, totalStages: interview.flow_version === 2 ? 5 : 3,
    question: turn.question, messages: turn.messages || undefined,
    deadline: turn.deadline?.getTime(), processing: !!turn.submitted_at,
    draft: turn.draft, revision: Number(turn.draft_revision),
  };
}

export async function claim(inviteHash: string, browserHash: string, email: string) {
  const interview = await guideFor(inviteHash, browserHash);
  if (interview.status !== 'pending' || (interview.expires_at && interview.expires_at.getTime() <= Date.now())) return state(inviteHash, browserHash);
  if (interview.flow_version === 2) return claimJob(interview, inviteHash, browserHash, email);
  const ranked = rankedScenarios(interview.profile);
  const taken = await takenScenarios(db());
  const suggested = ranked.find(scenario => !taken.has(scenarioSignature(scenario)));
  let proposal: Awaited<ReturnType<typeof generateQuestions>> | undefined;
  let generationFailed = false;
  if (suggested) {
    try { proposal = await generateQuestions(suggested); } catch { generationFailed = true; }
  }

  await transaction(async client => {
    const fresh = await guideFor(inviteHash, browserHash, client, true);
    if (fresh.status !== 'pending' || (fresh.expires_at && fresh.expires_at.getTime() <= Date.now())) return;
    await client.query('SELECT pg_advisory_xact_lock($1)', [availabilityLock]);
    const used = await takenScenarios(client);
    for (const scenario of ranked) {
      const signature = scenarioSignature(scenario);
      if (used.has(signature)) continue;
      const fallback = { opening: scenario.opening, slack: scenario.slack };
      const candidates = [fallback];
      if (proposal && suggested?.id === scenario.id) candidates.unshift(proposal);
      for (const candidate of candidates) {
        const { opening, slack } = candidate;
        if (candidate !== fallback && await conflictsWithBank(client, scenario, [opening, slack])) continue;
        if (!(await isNewQuestion(client, opening)) || !(await isNewQuestion(client, slack))) continue;
        const pair = await client.query('SELECT similarity(normalize_question($1),normalize_question($2)) >= 0.64 AS conflict',
          [opening, slack]);
        if (pair.rows[0].conflict) continue;
        await client.query(
          `UPDATE interviews SET browser_hash=$2,claimed_at=now(),scenario_id=$3,scenario_signature=$4,
            status='active',invite_secret=NULL,candidate_email=$5,
            candidate_name=CASE WHEN public_invite_id IS NULL THEN candidate_name ELSE $5 END WHERE id=$1`, [fresh.id, browserHash, scenario.id, signature, email]);
        await client.query(
          `INSERT INTO turns (interview_id,stage,question,meeting_script,messages)
           VALUES ($1,1,$2,$3,NULL),($1,2,$4,NULL,$5)`, [fresh.id, opening, scenario.meeting, slack, JSON.stringify(scenario.messages)]);
        if (generationFailed || (proposal && suggested?.id === scenario.id && (proposal.opening !== opening || proposal.slack !== slack))) {
          await recordEvent(client, fresh.id, 1, generationFailed ? 'redacao_indisponivel' : 'redacao_similar');
        }
        return;
      }
    }
    await recordEvent(client, fresh.id, 0, 'banco_esgotado');
  });

  const next = await state(inviteHash, browserHash);
  return next.status === 'pending' ? { ...next, status: 'empty' } : next;
}

async function claimJob(interview: Interview, inviteHash: string, browserHash: string, email: string) {
  if (!await remainingRiddles()) return { ...(await state(inviteHash, browserHash)), status: 'empty' as const };
  for (let attempt = 0; attempt < 3; attempt++) {
    let proposal;
    try { proposal = await generateJobScenario(interview.job_description, interview.candidate_name); }
    catch { continue; }
    const { scenario, roleQuestion } = proposal;
    const accepted = await transaction(async client => {
      const fresh = await guideFor(inviteHash, browserHash, client, true);
      if (fresh.status !== 'pending' || (fresh.expires_at && fresh.expires_at.getTime() <= Date.now())) return true;
      await client.query('SELECT pg_advisory_xact_lock($1)', [availabilityLock]);
      const signature = scenarioSignature(scenario);
      if ((await takenScenarios(client)).has(signature)) return false;
      const { rows: [similarFacts] } = await client.query(
        `SELECT EXISTS(SELECT 1 FROM interviews WHERE scenario_data IS NOT NULL
          AND similarity(normalize_question((scenario_data->'facts'->>0) || ' ' || (scenario_data->'facts'->>1) || ' ' || (scenario_data->'facts'->>2) || ' ' || (scenario_data->'facts'->>3)), normalize_question($1)) >= 0.70) AS conflict`,
        [scenario.facts.join(' ')]);
      if (similarFacts.conflict) return false;
      for (const question of [scenario.opening, scenario.slack, roleQuestion]) {
        if (!await isNewQuestion(client, question)) return false;
      }
      const { rows: [pair] } = await client.query(`SELECT EXISTS(SELECT 1 FROM unnest($1::text[]) WITH ORDINALITY a(question,n)
        JOIN unnest($1::text[]) WITH ORDINALITY b(question,n) ON a.n<b.n
        WHERE similarity(normalize_question(a.question),normalize_question(b.question)) >= 0.64) AS conflict`,
        [[scenario.opening, scenario.slack, roleQuestion]]);
      if (pair.conflict) return false;
      const { rows } = await client.query<{ riddle_id: number }>('SELECT riddle_id FROM interviews WHERE riddle_id IS NOT NULL');
      const used = new Set(rows.map(row => row.riddle_id));
      const available = riddles.filter(item => !used.has(item.id));
      let riddle;
      while (available.length && !riddle) {
        const [candidate] = available.splice(randomInt(available.length), 1);
        if (await isNewQuestion(client, candidate.question)) riddle = candidate;
      }
      if (!riddle) return false;
      await client.query(`UPDATE interviews SET browser_hash=$2,claimed_at=now(),scenario_id=$3,scenario_signature=$4,
        status='active',invite_secret=NULL,candidate_email=$5,candidate_name=CASE WHEN public_invite_id IS NULL THEN candidate_name ELSE $5 END,
        scenario_data=$6,role_question=$7,riddle_id=$8 WHERE id=$1`,
        [fresh.id, browserHash, scenario.id, signature, email, JSON.stringify(scenario), roleQuestion, riddle.id]);
      await client.query(`INSERT INTO turns(interview_id,stage,question,meeting_script,messages)
        VALUES ($1,1,$2,$3,NULL),($1,2,$4,NULL,$5),($1,4,$6,NULL,NULL),($1,5,$7,NULL,NULL)`,
        [fresh.id, scenario.opening, scenario.meeting, scenario.slack, JSON.stringify(scenario.messages), roleQuestion, riddle.question]);
      return true;
    });
    if (accepted) return state(inviteHash, browserHash);
    if (!await remainingRiddles()) return { ...(await state(inviteHash, browserHash)), status: 'empty' as const };
  }
  throw new HttpError(503, 'geracao_vaga');
}

export async function speech(inviteHash: string, browserHash: string, clip: string, stage: number) {
  const interview = await guideFor(inviteHash, browserHash);
  if (interview.status !== 'active' || (clip !== 'intro' && interview.stage !== stage)) {
    throw new HttpError(409, 'etapa_indisponivel');
  }
  const turn = await currentTurn(db(), interview);
  const meeting = clip === 'meeting';
  const script = meeting ? turn.meeting_script : clip === 'intro' ? (interview.flow_version === 2 ? JOB_INTRO : INTRO) : turn.question;
  if (!script || (clip === 'intro' && stage !== 1)) throw new HttpError(404, 'audio_indisponivel');
  const config = configuration();
  const meetingId = meeting && interview.flow_version === 1 ? getScenario(interview.scenario_id).id : undefined;
  const isPrivateQuote = stage === 3 && clip === 'question';
  const key = hash(JSON.stringify([clip, script, meetingId, config.ttsModel, config.voice, config.meetingVoice, config.mock]));
  if (!isPrivateQuote) {
    const { rows: [cached] } = await db().query<{ clip: Buffer }>('SELECT clip FROM speech_cache WHERE key=$1', [key]);
    if (cached) return cached.clip;
  }
  try {
    const audio = await synthesize(script, meetingId, clip === 'intro');
    if (!isPrivateQuote) await db().query('INSERT INTO speech_cache VALUES ($1,$2) ON CONFLICT DO NOTHING', [key, audio]);
    return audio;
  } catch (error) {
    const paymentIssue = error instanceof ProviderError && error.reason === 'payment';
    await recordEvent(db(), interview.id, stage, paymentIssue ? 'sintese_pagamento' : 'sintese');
    throw new HttpError(503, paymentIssue ? 'servico_voz_indisponivel' : 'sintese');
  }
}

export async function begin(inviteHash: string, browserHash: string, stage: number) {
  await transaction(async client => {
    const interview = await guideFor(inviteHash, browserHash, client, true);
    if (interview.status !== 'active' || interview.stage !== stage) return;
    const turn = await currentTurn(client, interview, true);
    if (turn.deadline) return;
    await client.query(
      `UPDATE turns SET opened_at=stamp,deadline=stamp+make_interval(secs=>$3)
       FROM (SELECT clock_timestamp() AS stamp) AS started WHERE interview_id=$1 AND stage=$2`,
      [interview.id, stage, TURN_SECONDS]);
  });
  return state(inviteHash, browserHash);
}

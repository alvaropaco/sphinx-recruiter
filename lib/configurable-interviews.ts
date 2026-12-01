import type { PoolClient } from 'pg';
import { z } from 'zod';
import { configuration } from './config';
import { db, transaction } from './db';
import { presentation, publicPresentation } from './presentation';
import type { Presentation } from './presentation-schema';
import { getRiddle } from './riddles';
import { hash, HttpError, json, privateHeaders } from './security';
import type { VacancyDefinition } from './vacancy-schema';
import { voiceBinding, voiceGrant, voiceSample, type VoiceBinding } from './voice-provider';
import { NextResponse } from 'next/server';

const grace = 25_000;
export type Snapshot = { definition: VacancyDefinition; brand: Presentation; notice: string; deleteConversations: boolean; voiceBinding?: VoiceBinding; riddles?: Record<string,{ question: string; answer: string }> };
type Session = { id: string; stage: number; status: string; snapshot: Snapshot; deleted_at: Date | null; retain_until: Date | null };
type Turn = {
  configurable_turn: string; stage: number; server_now: Date; question: string; deadline: Date | null; opened_at: Date | null;
  draft: string; draft_revision: string; response: string | null; answer_state: string | null;
  finish_requested_at: Date | null; finish_manifest: Manifest | null;
};
type Queries = ReturnType<typeof db>;
const manifestSchema = z.array(z.object({ segment: z.uuid(), parts: z.number().int().min(1).max(162) })).max(12)
  .refine(values => new Set(values.map(value => value.segment)).size === values.length);
type Manifest = z.infer<typeof manifestSchema>;
const inputSchema = z.object({
  action: z.enum(['state','claim','begin','draft','finish','voice_session','voice_transcript','speech']),
  turn: z.uuid().optional(), email: z.email().max(254).optional(), seen: z.string().max(128).optional(),
  text: z.string().max(4000).optional(), revision: z.number().int().min(0).max(2_147_483_647).optional(),
  manifest: manifestSchema.optional(), segment: z.uuid().optional(), event: z.number().int().min(0).max(2_147_483_647).optional(),
  role: z.enum(['agent','user']).optional(),
});

export async function isConfigurable(digest: string) {
  const { rows: [row] } = await db().query('SELECT vacancy_id FROM public_invites WHERE company_id=sphinx_company() AND invite_hash=$1', [digest]);
  return !!row?.vacancy_id;
}

function derived(digest: string, browser: string) {
  return hash('public-interview-v3:' + digest + ':' + hash(browser));
}

async function session(client: Queries, digest: string, browser: string, lock = false) {
  const { rows: [row] } = await client.query<Session>(`SELECT id,stage,status,snapshot,deleted_at,retain_until FROM interviews
     WHERE company_id=sphinx_company() AND invite_hash=$1 AND browser_hash=$2 AND flow_version=3 ${lock ? 'FOR UPDATE' : ''}`,
  [derived(digest, browser), hash(browser)]);
  if (row && (row.deleted_at || (row.retain_until && row.retain_until.getTime() <= Date.now())))
    throw new HttpError(404, 'sessao_indisponivel');
  return row;
}

async function entry(client: Queries, digest: string, lock: boolean) {
  const { rows: [invite] } = await client.query(
    `SELECT id,expires_at,vacancy_id FROM public_invites WHERE company_id=sphinx_company() AND invite_hash=$1 AND vacancy_id IS NOT NULL
    ${lock ? 'FOR UPDATE' : ''}`, [digest]);
  if (!invite) throw new HttpError(404, 'convite_indisponivel');
  const { rows: [vacancy] } = await client.query(
    `SELECT v.status,v.published_id,r.definition FROM vacancies v JOIN vacancy_revisions r ON r.id=v.published_id
      WHERE v.company_id=sphinx_company() AND v.id=$1 ${lock ? 'FOR SHARE OF v' : ''}`, [invite.vacancy_id]);
  if (!configuration().configurable || (invite.expires_at && invite.expires_at.getTime() <= Date.now()) || vacancy?.status !== 'open')
    throw new HttpError(410, 'convite_expirado');
  const brand = await presentation(client, lock);
  if (!brand.policy_id) throw new HttpError(503, 'politica_indisponivel');
  const definition = vacancy.definition as VacancyDefinition;
  const effective = { ...brand.published, avatar: definition.avatar ?? brand.published.avatar, voice: definition.voice ?? brand.published.voice };
  const seen = hash([vacancy.published_id, brand.presentation_id, brand.policy_id].join(':'));
  return { invite, vacancy, brand, definition, effective, seen };
}

async function candidateClaim(digest: string, browser: string, email: string, seen: string) {
  await transaction(async client => {
    await client.query('SELECT id FROM public_invites WHERE company_id=sphinx_company() AND invite_hash=$1 FOR UPDATE',[digest]);
    if (await session(client, digest, browser)) return;
    const view = await entry(client, digest, true);
    if (view.seen !== seen) throw new HttpError(409, 'versao_desatualizada');
    const voice = view.definition.questions.some(q => q.mode==='oral') ? await voiceBinding(view.effective.voice,client) : undefined;
    if (voice && !configuration().mock && (!voice.agent_id || !voice.version_id)) throw new HttpError(503,'servico_voz_indisponivel');
    const snapshot: Snapshot = { definition: view.definition, brand: view.effective, notice: view.brand.notice, voiceBinding: voice,
      deleteConversations: view.brand.provider_profile?.deleteConversations === true,
      riddles: Object.fromEntries(view.definition.questions.flatMap(item => {
        const riddle = item.source === 'riddle' ? getRiddle(item.riddleId ?? null) : null;
        return riddle ? [[item.id,{ question: riddle.question, answer: riddle.answer }]] : [];
      })) };
    await client.query(`INSERT INTO interviews(candidate_name,candidate_email,invite_hash,browser_hash,claimed_at,status,
        public_invite_id,job_description,flow_version,vacancy_id,vacancy_revision_id,presentation_id,policy_id,snapshot,retain_until)
      VALUES ($1,$2,$3,$4,now(),'active',$5,$6,3,$7,$8,$9,$10,$11,
        CASE WHEN $12::int IS NULL THEN NULL ELSE now()+make_interval(days=>$12) END)
      ON CONFLICT(invite_hash) DO NOTHING`, [
      view.definition.title, email.toLowerCase(), derived(digest, browser), hash(browser), view.invite.id, view.definition.description,
      view.invite.vacancy_id, view.vacancy.published_id, view.brand.presentation_id, view.brand.policy_id, JSON.stringify(snapshot), view.brand.retention_days,
    ]);
  });
}

async function existingTurn(client: Queries, interview: Session, turn?: string, lock = false) {
  const { rows: [row] } = await client.query<Turn>(`SELECT configurable_turn,stage,question,deadline,opened_at,draft,draft_revision,response,answer_state,
    finish_requested_at,finish_manifest,clock_timestamp() AS server_now FROM turns WHERE company_id=sphinx_company() AND interview_id=$1
    AND ${turn ? 'configurable_turn=$2' : 'stage=$2'} ${lock ? 'FOR UPDATE' : ''}`, [interview.id, turn || interview.stage]);
  return row;
}

async function materialize(client: PoolClient, interview: Session) {
  const choice = interview.snapshot.definition.questions[interview.stage - 1];
  const existing = await existingTurn(client, interview);
  if (existing || !choice) return existing;
  let question = choice.source === 'riddle' ? interview.snapshot.riddles?.[choice.id]?.question || getRiddle(choice.riddleId ?? null)?.question || choice.prompt : choice.prompt;
  if (choice.source === 'followup') {
    const prior = interview.snapshot.definition.questions.findIndex(item => item.id === choice.dependsOn) + 1;
    const { rows: [answer] } = await client.query(`SELECT t.response,t.answer_state,j.result FROM turns t LEFT JOIN interview_jobs j
      ON j.company_id=t.company_id AND j.interview_id=t.interview_id AND j.stage=t.stage AND j.kind='transcribe'
      WHERE t.company_id=sphinx_company() AND t.interview_id=$1 AND t.stage=$2`, [interview.id, prior]);
    if (answer && answer.answer_state !== 'unanswered' && answer.response === null && !answer.result) return undefined;
    const excerpt = answer?.response?.trim().slice(0, 160);
    question = excerpt ? 'Você mencionou: “' + excerpt + '”. ' + question : choice.fallback || question;
  }
  await client.query('INSERT INTO turns(interview_id,stage,question,configurable_turn) VALUES ($1,$2,$3,gen_random_uuid())', [interview.id, interview.stage, question]);
  return existingTurn(client, interview);
}

async function candidateState(digest: string, browser: string) {
  const current = await transaction(async client => {
    const interview = await session(client, digest, browser, true);
    if (!interview) return null;
    const turn = interview.status === 'active' ? await materialize(client, interview) : undefined;
    return { interview, turn };
  });
  const common = { flow: 3, mock: configuration().mock, now: Date.now() };
  if (!current) {
    const view = await entry(db(), digest, false);
    return { ...common, status: 'pending', title: view.definition.title, seen: view.seen, notice: view.brand.notice,
      needsMic: view.definition.questions.some(q => q.mode === 'oral'), totalStages: view.definition.questions.length,
      room: await publicPresentation(view.effective, db(), digest, browser) };
  }
  const { interview, turn } = current;
  if (turn) common.now=turn.server_now.getTime();
  const question = interview.snapshot.definition.questions[interview.stage - 1];
  return { ...common, id: interview.id, status: interview.status, title: interview.snapshot.definition.title, stage: interview.stage,
    totalStages: interview.snapshot.definition.questions.length, needsMic: interview.snapshot.definition.questions.some(q => q.mode === 'oral'),
    room: await publicPresentation(interview.snapshot.brand, db(), digest, browser), processing: !turn || !!turn.finish_requested_at,
    turn: turn?.configurable_turn, label: question?.label, mode: question?.mode, duration: question?.seconds,
    question: turn?.question, deadline: turn?.deadline?.getTime(), draft: turn?.draft, revision: Number(turn?.draft_revision || 0) };
}

function assertCurrent(interview: Session, turn: Turn) {
  if (interview.status !== 'active' || interview.stage !== turn.stage || turn.answer_state)
    throw new HttpError(409, 'etapa_indisponivel');
  return interview.snapshot.definition.questions[turn.stage - 1];
}

function closesAt(turn: Turn) {
  return Math.min(turn.deadline?.getTime() ?? 0, turn.finish_requested_at?.getTime() ?? Infinity) + grace;
}

async function finalize(client: Queries, interview: Session, turn: Turn, expired = false) {
  const choice = assertCurrent(interview, turn);
  const { rows: parts } = choice.mode === 'oral' ? await client.query<{ segment: string; part: number }>(
    'SELECT segment,part FROM recorded_audio_chunks WHERE company_id=sphinx_company() AND interview_id=$1 AND stage=$2',
    [interview.id, turn.stage]) : { rows: [] };
  const allParts = !!turn.finish_manifest && turn.finish_manifest.reduce((count,item) => count+item.parts,0)===parts.length
    && turn.finish_manifest.every(item =>
    Array.from({ length: item.parts }, (_, part) => part).every(part => parts.some(row => row.segment === item.segment && row.part === part)));
  if (choice.mode === 'oral' && !expired && !allParts) return;
  const hasAnswer = choice.mode === 'written' ? !!turn.draft.trim() : parts.length > 0;
  const outcome = !hasAnswer ? 'unanswered' : choice.mode === 'written' || allParts ? 'submitted' : 'partial';
  await client.query(`UPDATE turns SET answer_state=$3,submitted_at=clock_timestamp(),
    completion_reason=CASE WHEN clock_timestamp()>=deadline THEN 'timeout' ELSE 'manual' END,
    response=$4 WHERE company_id=sphinx_company() AND interview_id=$1 AND stage=$2`,
  [interview.id, turn.stage, outcome, choice.mode === 'written' ? turn.draft : hasAnswer ? null : '']);
  if (choice.mode === 'oral' && hasAnswer)
    await client.query("INSERT INTO interview_jobs(interview_id,stage,kind) VALUES ($1,$2,'transcribe') ON CONFLICT DO NOTHING", [interview.id, turn.stage]);
  if (turn.stage === interview.snapshot.definition.questions.length) {
    await client.query("UPDATE interviews SET status='completed',completed_at=now(),assessment_status='pending' WHERE company_id=sphinx_company() AND id=$1", [interview.id]);
    await client.query("INSERT INTO interview_jobs(interview_id,stage,kind) VALUES ($1,$2,'assess') ON CONFLICT DO NOTHING", [interview.id, turn.stage]);
  } else {
    await client.query('UPDATE interviews SET stage=stage+1 WHERE company_id=sphinx_company() AND id=$1', [interview.id]);
  }
}

export async function handleConfigurable(input: unknown, digest: string, browser: string) {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) throw new HttpError(422, 'dados_invalidos');
  const data = parsed.data;
  if (data.action === 'state') return json(await candidateState(digest, browser));
  if (data.action === 'claim') {
    if (!data.email || !data.seen) throw new HttpError(422, 'dados_invalidos');
    await candidateClaim(digest, browser, data.email, data.seen);
    return json(await candidateState(digest, browser));
  }
  if (!data.turn) throw new HttpError(422, 'dados_invalidos');
  if (['voice_session','speech'].includes(data.action)) {
    const current = await session(db(), digest, browser);
    if (!current) throw new HttpError(404, 'sessao_indisponivel');
    const turn = await existingTurn(db(), current, data.turn);
    if (!turn) throw new HttpError(404, 'etapa_indisponivel');
    const choice = assertCurrent(current, turn);
    if (turn.finish_requested_at || (turn.deadline && turn.deadline.getTime() <= turn.server_now.getTime()))
      throw new HttpError(409, 'etapa_indisponivel');
    if (data.action === 'speech') {
      if (choice.mode !== 'written') throw new HttpError(409, 'etapa_indisponivel');
      const audio = await voiceSample(current.snapshot.brand.voice, turn.question, current.snapshot.voiceBinding);
      return new NextResponse(new Uint8Array(audio), { headers: { ...privateHeaders, 'Content-Type': 'audio/mpeg' } });
    }
    if (choice.mode !== 'oral') throw new HttpError(409, 'etapa_indisponivel');
    const grant = await voiceGrant(current.snapshot.brand.voice, current.snapshot.deleteConversations, current.snapshot.voiceBinding);
    if (grant.providerId) {
      const providerId = grant.providerId;
      const saved = await transaction(async client => {
        const bound = await session(client, digest, browser, true);
        if (!bound || bound.status !== 'active' || bound.stage !== turn.stage) return false;
        await client.query('INSERT INTO provider_conversations(id,interview_id,stage,provider_revision) VALUES ($1,$2,$3,$4)',
          [providerId, bound.id, turn.stage, grant.providerRevision]);
        return true;
      });
      if (!saved) throw new HttpError(409, 'etapa_indisponivel');
    }
    const { providerId: _private, providerRevision: _revision, ...access } = grant;
    return json({ ...access, question: turn.question, firstMessage: turn.deadline ? 'Continue sua resposta no tempo que resta.' :
      [turn.stage === 1 ? current.snapshot.brand.welcome : '', turn.question].filter(Boolean).join(' ') });
  }
  await transaction(async client => {
    const interview = await session(client, digest, browser, true);
    if (!interview) throw new HttpError(404, 'sessao_indisponivel');
    const turn = await existingTurn(client, interview, data.turn, true);
    if (!turn) throw new HttpError(404, 'etapa_indisponivel');
    if (turn.answer_state && data.action === 'finish') return;
    const choice = assertCurrent(interview, turn);
    if (data.action === 'begin') {
      await client.query(`UPDATE turns SET opened_at=statement_timestamp(),deadline=statement_timestamp()+make_interval(secs=>$3)
        WHERE company_id=sphinx_company() AND interview_id=$1 AND stage=$2 AND deadline IS NULL`, [interview.id, turn.stage, choice.seconds]);
      return;
    }
    if (!turn.deadline || turn.server_now.getTime() >= closesAt(turn)) throw new HttpError(409, 'etapa_indisponivel');
    if (data.action === 'voice_transcript') {
      if (choice.mode !== 'oral' || !data.text?.trim() || !data.segment || data.event === undefined || !data.role)
        throw new HttpError(422, 'dados_invalidos');
      const budget = await client.query(`SELECT count(*)::int AS total FROM live_transcripts
        WHERE company_id=sphinx_company() AND interview_id=$1 AND stage=$2`, [interview.id, turn.stage]);
      if (budget.rows[0].total >= 180) throw new HttpError(413, 'dados_grandes');
      await client.query(`INSERT INTO live_transcripts(interview_id,stage,segment,event_id,text,role)
        VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`, [interview.id, turn.stage, data.segment, data.event, data.text.trim(), data.role]);
      return;
    }
    if (data.text !== undefined && choice.mode === 'written' && data.revision !== undefined &&
       (turn.server_now.getTime() < turn.deadline.getTime() || data.action === 'finish') && !turn.finish_requested_at) {
      if (data.revision === Number(turn.draft_revision) && data.text !== turn.draft)
        throw new HttpError(409, 'versao_desatualizada');
      if (data.revision > Number(turn.draft_revision)) {
        await client.query('UPDATE turns SET draft=$3,draft_revision=$4 WHERE company_id=sphinx_company() AND interview_id=$1 AND stage=$2',
          [interview.id, turn.stage, data.text, data.revision]);
        turn.draft = data.text;
      }
    }
    if (data.action === 'finish') {
      if (choice.mode === 'oral' && !turn.finish_requested_at) {
        const manifest = data.manifest ?? null;
        await client.query(`UPDATE turns SET finish_requested_at=now(),finish_manifest=$3 WHERE company_id=sphinx_company()
          AND interview_id=$1 AND stage=$2`, [interview.id, turn.stage, manifest === null ? null : JSON.stringify(manifest)]);
        turn.finish_manifest = manifest;
      } else if (choice.mode === 'oral' && data.manifest && !turn.finish_manifest) {
        await client.query('UPDATE turns SET finish_manifest=$3 WHERE company_id=sphinx_company() AND interview_id=$1 AND stage=$2',
          [interview.id, turn.stage, JSON.stringify(data.manifest)]);
        turn.finish_manifest = data.manifest;
      }
      if (choice.mode==='oral' && data.manifest && turn.finish_manifest) {
        const digest = (manifest: Manifest) => manifest.map(item => item.segment+':'+item.parts).sort().join(',');
        if (digest(data.manifest)!==digest(turn.finish_manifest)) throw new HttpError(409,'manifesto_divergente');
      }
      await finalize(client, interview, turn);
    }
  });
  if (data.action === 'voice_transcript') return json({ ok: true });
  return json(await candidateState(digest, browser));
}

export async function uploadConfigurable(request: Request, digest: string, browser: string, bytes: Buffer) {
  const parsed = z.object({ turn: z.uuid(), segment: z.uuid(), part: z.number().int().min(0).max(161), offset: z.number().int().min(0).max(4_800_000) })
    .safeParse({ turn: request.headers.get('x-turn'), segment: request.headers.get('x-segment'),
      part: Number(request.headers.get('x-part') ?? -1), offset: Number(request.headers.get('x-offset') ?? -1) });
  if (!parsed.success || bytes.length < 2 || bytes.length > 64_000 || bytes.length % 2) throw new HttpError(422, 'dados_invalidos');
  const data = parsed.data;
  return transaction(async client => {
    const interview = await session(client, digest, browser, true);
    if (!interview) throw new HttpError(404, 'sessao_indisponivel');
    const turn = await existingTurn(client, interview, data.turn, true);
    if (!turn) throw new HttpError(404, 'etapa_indisponivel');
    const params = [interview.id,turn.stage,data.segment,data.part];
    const { rows: [prior] } = await client.query<{ bytes: Buffer; part_offset: number }>(
      'SELECT bytes,part_offset FROM recorded_audio_chunks WHERE company_id=sphinx_company() AND interview_id=$1 AND stage=$2 AND segment=$3 AND part=$4', params);
    if (prior) {
      if (prior.part_offset !== data.offset || !prior.bytes.equals(bytes)) throw new HttpError(409, 'parte_divergente');
      return json({ accepted: true, duplicate: true });
    }
    const choice = assertCurrent(interview, turn);
    if (choice.mode !== 'oral' || !turn.deadline || turn.server_now.getTime() >= closesAt(turn))
      throw new HttpError(409, 'etapa_indisponivel');
    const max = choice.seconds * 16000;
    const { rows: [budget] } = await client.query(`SELECT count(*)::int AS parts, coalesce(sum(octet_length(bytes)),0)::int AS total,
      count(DISTINCT segment)::int AS segments,min(capture_order) FILTER (WHERE segment=$3) AS existing,
      coalesce(bool_or(part_offset < $4 AND part_offset+octet_length(bytes)/2 > $5),false) AS overlaps
      FROM recorded_audio_chunks WHERE company_id=sphinx_company() AND interview_id=$1 AND stage=$2`,
    [interview.id, turn.stage, data.segment, data.offset + bytes.length / 2, data.offset]);
    if (data.offset + bytes.length / 2 > max || budget.total + bytes.length > max*2 || budget.parts >= 162 ||
        budget.overlaps || (budget.existing === null && budget.segments >= 12)) throw new HttpError(413, 'limite_audio');
    await client.query(`INSERT INTO recorded_audio_chunks(interview_id,stage,segment,part,sample_rate,bytes,part_offset,capture_order)
      VALUES ($1,$2,$3,$4,16000,$5,$6,$7)`, [...params, bytes, data.offset, budget.existing ?? budget.segments]);
    if (turn.finish_requested_at && turn.finish_manifest) await finalize(client,interview,turn);
    return json({ accepted: true });
  });
}

export async function expireConfigurableTurns() {
  await transaction(async client => {
    const { rows } = await client.query<Session>(`SELECT i.id,i.stage,i.status,i.snapshot,i.deleted_at,i.retain_until
      FROM interviews i JOIN turns t ON t.company_id=i.company_id AND t.interview_id=i.id AND t.stage=i.stage
      WHERE i.company_id=sphinx_company() AND i.flow_version=3 AND i.deleted_at IS NULL AND i.status='active'
      AND (i.retain_until IS NULL OR i.retain_until>now()) AND t.answer_state IS NULL AND t.deadline IS NOT NULL
      AND least(coalesce(t.finish_requested_at,t.deadline),t.deadline)+interval '25 seconds'<=clock_timestamp()
      ORDER BY t.deadline LIMIT 10 FOR UPDATE OF i SKIP LOCKED`);
    for (const interview of rows) {
      const turn = await existingTurn(client, interview, undefined, true);
      await finalize(client, interview, turn, true);
    }
  });
}

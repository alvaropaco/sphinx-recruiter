import { handleConfigurable, isConfigurable, uploadConfigurable } from '../../../lib/configurable-interviews';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db, inviteCompany, transaction, withCompany } from '../../../lib/db';
import { configuration } from '../../../lib/config';
import { begin, claim, currentTurn, guideFor, interviewScenario, recordEvent, speech, state, UPLOAD_GRACE_SECONDS } from '../../../lib/interviews';
import { BROWSER_COOKIE, bodyJson, checkOrigin, cookie, failure, hash, HttpError, json, limitedBody, privateHeaders, token, tokenPattern } from '../../../lib/security';
import { resolveInvite } from '../../../lib/public-invites';
import { INTRO, JOB_INTRO, sentenceCount } from '../../../lib/shared';

export const runtime = 'nodejs';
const requestSchema = z.object({
  invite: z.string().regex(tokenPattern),
  action: z.enum(['state', 'claim', 'speech', 'begin', 'draft', 'finish', 'issue', 'voice_session', 'voice_transcript']),
  stage: z.number().int().min(1).max(5).optional(),
  email: z.email().max(254).optional(),
  clip: z.enum(['intro', 'meeting', 'question']).optional(),
  text: z.string().max(4000).optional(),
  segment: z.uuid().optional(),
  role: z.enum(['user', 'agent']).default('user'),
  event: z.number().int().min(0).max(2147483647).optional(),
  revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
  issue: z.enum(['microfone', 'gravacao', 'conexao', 'reproducao', 'armazenamento']).optional(),
});

type RequestData = z.infer<typeof requestSchema>;

function browser(request: NextRequest) {
  const value = request.cookies.get(BROWSER_COOKIE)?.value;
  return value && tokenPattern.test(value) ? value : undefined;
}

async function changeTurn(invite: string, browserHash: string, data: RequestData) {
  await transaction(async client => {
    const interview = await guideFor(invite, browserHash, client, true);
    if (data.action === 'issue' && data.issue && data.stage && interview.browser_hash && data.stage <= interview.stage) {
      await recordEvent(client, interview.id, data.stage, data.issue);
      return;
    }
    if (interview.status !== 'active' || interview.stage !== data.stage) return;
    const turn = await currentTurn(client, interview, true);
    if (!turn.deadline || turn.submitted_at) return;
    const now = Date.now();
    const deadline = turn.deadline.getTime();
    if (now >= deadline + UPLOAD_GRACE_SECONDS * 1000) return;
    if (data.text !== undefined && data.revision !== undefined && turn.stage === 2
      && (data.action === 'finish' || now < deadline)) {
      if (data.text.length > 600 || sentenceCount(data.text) > 2) throw new HttpError(422, 'duas_frases');
      await client.query(
        'UPDATE turns SET draft=$3,draft_revision=$4 WHERE interview_id=$1 AND stage=$2 AND draft_revision<$4',
        [interview.id, turn.stage, data.text, data.revision]);
    }
    if (data.action === 'finish') {
      await client.query(
        `UPDATE turns SET submitted_at=clock_timestamp(),
           completion_reason=CASE WHEN clock_timestamp()>=deadline THEN 'timeout' ELSE 'manual' END
         WHERE interview_id=$1 AND stage=$2`, [interview.id, turn.stage]);
    }
  });
  return json(await state(invite, browserHash));
}

async function upload(request: NextRequest) {
  const invite = request.headers.get('x-interview') || '';
  if (request.headers.has('x-turn')) {
    const secret = browser(request);
    if (!secret || !tokenPattern.test(invite)) throw new HttpError(400, 'dados_invalidos');
    const digest = hash(invite);
    const owner = await inviteCompany(digest);
    if (!owner) throw new HttpError(404, 'convite_indisponivel');
    const bytes = await limitedBody(request, 64_000);
    return withCompany(owner, () => uploadConfigurable(request, digest, secret, bytes));
  }
  const checked = z.object({
    invite: z.string().regex(tokenPattern),
    stage: z.union([z.literal(1), z.literal(3), z.literal(4), z.literal(5)]),
    segment: z.uuid(),
    part: z.number().int().min(0).max(179),
    rate: z.number().int().min(8000).max(96000),
  }).safeParse({
    invite, stage: Number(request.headers.get('x-stage')),
    segment: request.headers.get('x-segment'),
    part: Number(request.headers.get('x-part') ?? -1),
    rate: Number(request.headers.get('x-sample-rate')),
  });
  const secret = browser(request);
  if (!secret || !checked.success) throw new HttpError(400, 'dados_invalidos');
  const { stage, segment, part, rate } = checked.data;
  const owner = await inviteCompany(hash(invite));
  if (!owner) throw new HttpError(404, 'convite_indisponivel');
  return withCompany(owner, async () => {
    const resolved = await resolveInvite(invite, secret);
    const bytes = await limitedBody(request, 400_000);
    if (bytes.length < 2 || bytes.length % 2) throw new HttpError(400, 'dados_invalidos');
    const table = request.headers.get('x-recording') === 'retained' ? 'recorded_audio_chunks' : 'audio_chunks';
    const accepted = await transaction(async client => {
      const interview = await guideFor(resolved, hash(secret), client, true);
      if (interview.status !== 'active' || interview.stage !== stage) return false;
      const turn = await currentTurn(client, interview, true);
      if (turn.submitted_at || !turn.deadline || Date.now() >= turn.deadline.getTime() + UPLOAD_GRACE_SECONDS * 1000) return false;
      const { rows: [budget] } = await client.query(
        `SELECT coalesce(sum(octet_length(bytes)),0)::int AS total,count(DISTINCT segment)::int AS segments,
           coalesce(bool_or(segment=$3 AND part=$4),false) AS duplicate,
           coalesce(bool_or(segment=$3),false) AS known,
           coalesce(bool_or(segment=$3 AND sample_rate<>$5),false) AS wrong_rate
         FROM ${table} WHERE interview_id=$1 AND stage=$2`, [interview.id, stage, segment, part, rate]);
      if (budget.duplicate) return true;
      if (budget.total + bytes.length > 22_000_000 || (budget.segments >= 12 && !budget.known) || budget.wrong_rate) {
        throw new HttpError(413, 'limite_audio');
      }
      await client.query(
        `INSERT INTO ${table}(interview_id,stage,segment,part,sample_rate,bytes) VALUES ($1,$2,$3,$4,$5,$6)`,
        [interview.id, stage, segment, part, rate, bytes]);
      return true;
  });
  return json({ accepted });
  });
}

export async function POST(request: NextRequest) {
  try {
    checkOrigin(request);
    if (request.headers.get('content-type') === 'application/octet-stream') return await upload(request);
    const input = await bodyJson(request);
    const parsed = requestSchema.safeParse(input);
    if (!parsed.success) throw new HttpError(400, 'dados_invalidos');
    const data = parsed.data;
    const existingBrowser = browser(request);
    if (!existingBrowser && data.action !== 'state') throw new HttpError(403, 'navegador');
    const secret = existingBrowser ?? token();
    const browserHash = hash(secret);
    const owner = await inviteCompany(hash(data.invite));
    if (!owner) throw new HttpError(404, 'convite_indisponivel');
    return await withCompany(owner, async () => {
      const digest = hash(data.invite);
      if (await isConfigurable(digest)) {
        const response = await handleConfigurable(input, digest, secret);
        if (!existingBrowser) response.cookies.set(BROWSER_COOKIE, secret, cookie(60 * 60 * 24 * 30));
        return response;
      }
      const invite = await resolveInvite(data.invite, secret);
      if (data.action === 'state') {
        const response = json(await state(invite, browserHash));
        if (!existingBrowser) response.cookies.set(BROWSER_COOKIE, secret, cookie(60 * 60 * 24 * 30));
        return response;
      }
      if (data.action === 'claim') {
        if (!data.email) throw new HttpError(422, 'email');
        return json(await claim(invite, browserHash, data.email));
      }
      if (!data.stage) throw new HttpError(400, 'dados_invalidos');
      if (data.action === 'begin') return json(await begin(invite, browserHash, data.stage));
      if (data.action === 'voice_session') {
        const interview = await guideFor(invite, browserHash);
        if (interview.status !== 'active' || interview.stage !== data.stage || !interview.browser_hash)
          throw new HttpError(409, 'etapa_indisponivel');
        const turn = await currentTurn(db(), interview);
        if (turn.submitted_at) throw new HttpError(409, 'etapa_indisponivel');
        let signedUrl = 'wss://example.test/voice';
        if (!configuration().mock) {
          const agentId = process.env.ELEVENLABS_AGENT_ID;
          if (!agentId) throw new HttpError(503, 'servico_voz_indisponivel');
          const response = await fetch('https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=' + encodeURIComponent(agentId), {
            headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY! }, cache: 'no-store', signal: AbortSignal.timeout(12000),
          });
          if (!response.ok) throw new HttpError(503, 'servico_voz_indisponivel');
          signedUrl = z.object({ signed_url: z.url() }).parse(await response.json()).signed_url;
        }
        const introductory = data.stage === 1 ? [interview.flow_version === 2 ? JOB_INTRO : INTRO, turn.meeting_script, turn.question].filter(Boolean).join(' ') : turn.question;
        const scenario = interviewScenario(interview);
        const context = {
          stage: data.stage,
          jobDescription: interview.flow_version === 2 ? interview.job_description : undefined,
          meeting: scenario.meeting,
          slack: data.stage >= 2 ? scenario.messages : undefined,
          change: data.stage >= 3 ? scenario.change : undefined,
          question: turn.question,
        };
        return json({ signedUrl, context, firstMessage: turn.deadline
          ? 'Estamos de volta. Continue sua resposta no tempo que resta.'
          : introductory });
      }
      if (data.action === 'voice_transcript') {
        if (!data.text?.trim() || !/\p{L}/u.test(data.text) || !data.segment || data.event === undefined || (data.role === 'user' && data.stage === 2))
          throw new HttpError(400, 'dados_invalidos');
        await transaction(async client => {
          const interview = await guideFor(invite, browserHash, client, true);
          if (interview.status !== 'active' || interview.stage !== data.stage) throw new HttpError(409, 'etapa_indisponivel');
          const turn = await currentTurn(client, interview, true);
          if (turn.submitted_at ||
            (data.role === 'user' && (!turn.deadline || Date.now() >= turn.deadline.getTime() + UPLOAD_GRACE_SECONDS * 1000)))
            throw new HttpError(409, 'etapa_indisponivel');
          const prior = await client.query(
            'SELECT 1 FROM live_transcripts WHERE interview_id=$1 AND stage=$2 AND segment=$3 AND event_id=$4 AND role=$5',
            [interview.id, data.stage, data.segment, data.event, data.role]);
          if (prior.rowCount) return;
          const { rows: [budget] } = await client.query(
            'SELECT count(*)::int AS items,coalesce(sum(length(text)),0)::int AS size FROM live_transcripts WHERE interview_id=$1 AND stage=$2',
            [interview.id, data.stage]);
          if (budget.items >= 180 || budget.size + data.text!.length > 24000) throw new HttpError(413, 'dados_grandes');
          await client.query(
            `INSERT INTO live_transcripts(interview_id,stage,segment,event_id,text,role) VALUES ($1,$2,$3,$4,$5,$6)
             ON CONFLICT DO NOTHING`, [interview.id, data.stage, data.segment, data.event, data.text!.trim(), data.role]);
        });
        return json({ ok: true });
      }
      if (data.action === 'speech' && data.clip) {
        const bytes = await speech(invite, browserHash, data.clip, data.stage);
        return new NextResponse(new Uint8Array(bytes), { headers: { ...privateHeaders, 'Content-Type': 'audio/mpeg' } });
      }
      if (['draft','finish','issue'].includes(data.action)) return await changeTurn(invite, browserHash, data);
      throw new HttpError(400, 'dados_invalidos');
    });
  } catch (error) {
    return failure(error);
  }
}

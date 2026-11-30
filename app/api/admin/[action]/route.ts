import QRCode from 'qrcode';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { configuration } from '../../../../lib/config';
import { db, transaction } from '../../../../lib/db';
import { remainingRiddles, remainingScenarios } from '../../../../lib/interviews';
import { getRiddle } from '../../../../lib/riddles';
import { ADMIN_COOKIE, bodyJson, checkOrigin, cookie, equivalent, failure, hash, HttpError, isAdmin, json, makeAdminSession, seal, token, unseal } from '../../../../lib/security';
import { JOB_CRITERIA } from '../../../../lib/shared';
import { wave } from '../../../../lib/worker';

type Context = { params: Promise<{ action: string }> };
const identifier = z.uuid();
function requireId(value: unknown) {
  const result = identifier.safeParse(value);
  if (!result.success) throw new HttpError(400, 'dados_invalidos');
  return result.data;
}

async function invitation(secret: string, expiresAt: Date | null) {
  const link = configuration().origin + '/entrevista#' + secret;
  return { link, qr: await QRCode.toDataURL(link, { margin: 4, width: 336, errorCorrectionLevel: 'M' }), expiresAt };
}

async function login(request: NextRequest, data: unknown) {
  const result = z.object({ password: z.string().max(512) }).safeParse(data);
  if (!result.success) throw new HttpError(400, 'dados_invalidos');
  const ip = request.headers.get('x-real-ip') || 'local';
  const bucket = hash(ip.slice(0, 100));
  const accepted = await transaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock(914652)');
    await client.query("DELETE FROM login_failures WHERE created_at<now()-interval '10 minutes'");
    const { rows: [counts] } = await client.query(
      'SELECT count(*)::int AS total,count(*) FILTER (WHERE bucket=$1)::int AS personal FROM login_failures', [bucket]);
    if (counts.total >= 60 || counts.personal >= 10) throw new HttpError(429, 'muitas_tentativas');
    if (equivalent(result.data.password, configuration().password)) {
      await client.query('DELETE FROM login_failures WHERE bucket=$1', [bucket]);
      return true;
    }
    await client.query('INSERT INTO login_failures(bucket) VALUES ($1)', [bucket]);
    return false;
  });
  if (!accepted) throw new HttpError(401, 'credenciais');
  const response = json({ ok: true });
  response.cookies.set(ADMIN_COOKIE, makeAdminSession(), cookie(8 * 3600));
  return response;
}

export async function GET(request: NextRequest, context: Context) {
  try {
    if (!isAdmin(request)) throw new HttpError(401, 'login');
    const { action } = await context.params;
    if (action === 'list') {
      const [results, remaining, riddlesRemaining, links] = await Promise.all([
        db().query(`SELECT id,candidate_name,status,stage,expires_at,created_at,completed_at,
           EXISTS(SELECT 1 FROM technical_events e WHERE e.interview_id=i.id AND code='banco_esgotado') AS bank_issue
           FROM interviews i ORDER BY created_at DESC`),
        remainingScenarios(),
        remainingRiddles(),
        db().query('SELECT id,label,created_at,expires_at FROM public_invites ORDER BY created_at DESC'),
      ]);
      return json({ interviews: results.rows, remaining, riddlesRemaining, links: links.rows });
    }
    const id = requireId(request.nextUrl.searchParams.get('id'));
    if (action === 'audio') {
      const stage = Number(request.nextUrl.searchParams.get('stage'));
      const segment = requireId(request.nextUrl.searchParams.get('segment'));
      if (![1,3,4,5].includes(stage)) throw new HttpError(400, 'dados_invalidos');
      const { rows: [recording] } = await db().query<{ rate: number; audio: Buffer }>(
        `SELECT min(sample_rate) AS rate,string_agg(bytes,''::bytea ORDER BY part) AS audio
         FROM recorded_audio_chunks WHERE interview_id=$1 AND stage=$2 AND segment=$3 HAVING count(*)>0`, [id, stage, segment]);
      if (!recording) throw new HttpError(404, 'audio_indisponivel');
      return new NextResponse(new Uint8Array(wave(recording.audio, recording.rate)), { headers: {
        'Content-Type': 'audio/wav', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': 'inline; filename="resposta.wav"',
      } });
    }
    if (action === 'detail') {
      const [details, turns, events, agentMessages, recordings] = await Promise.all([
        db().query(`SELECT id,candidate_name,candidate_email,profile,job_description,flow_version,riddle_id,stage,status,created_at,expires_at,completed_at,evaluation,reviewer_scores,reviewer_notes,
          invite_secret IS NOT NULL AND (expires_at IS NULL OR expires_at>now()) AS can_share FROM interviews WHERE id=$1`, [id]),
        db().query(`SELECT stage,question,messages,meeting_script,opened_at,deadline,submitted_at,completion_reason,
          reference_source,reference_quote,response,draft FROM turns WHERE interview_id=$1 ORDER BY stage`, [id]),
        db().query('SELECT stage,code,attempts,last_seen FROM technical_events WHERE interview_id=$1 ORDER BY last_seen DESC', [id]),
        db().query("SELECT stage,text FROM live_transcripts WHERE interview_id=$1 AND role='agent' ORDER BY created_at,segment,event_id", [id]),
        db().query('SELECT stage,segment,min(created_at) AS started_at FROM recorded_audio_chunks WHERE interview_id=$1 GROUP BY stage,segment ORDER BY min(created_at)', [id]),
      ]);
      if (!details.rowCount) throw new HttpError(404, 'sessao_indisponivel');
      return json({ ...details.rows[0], riddle_solution: getRiddle(details.rows[0].riddle_id)?.answer || null, turns: turns.rows, events: events.rows, agent_messages: agentMessages.rows, recordings: recordings.rows });
    }
    if (action === 'invite') {
      const { rows: [row] } = await db().query(
        `SELECT invite_secret,expires_at FROM public_invites WHERE id=$1 AND (expires_at IS NULL OR expires_at>now())
         UNION ALL
         SELECT invite_secret,expires_at FROM interviews WHERE id=$1 AND status='pending' AND (expires_at IS NULL OR expires_at>now())`, [id]);
      if (!row?.invite_secret) throw new HttpError(404, 'convite_indisponivel');
      return json(await invitation(unseal(row.invite_secret), row.expires_at));
    }
    throw new HttpError(404, 'rota');
  } catch (error) {
    return failure(error);
  }
}

const createSchema = z.object({
  name: z.string().trim().min(1).max(150),
  profile: z.string().trim().max(2000).default(''),
  jobDescription: z.union([z.literal(''), z.string().trim().min(30).max(8000)]).default(''),
  hours: z.number().int().min(1).max(168).nullable().default(48),
});

const reviewSchema = z.object({
  id: identifier, notes: z.string().max(6000),
  scores: z.object(Object.fromEntries(JOB_CRITERIA.map(([key]) => [
    key, z.number().int().min(0).max(2).nullable().optional(),
  ]))),
});

export async function POST(request: NextRequest, context: Context) {
  try {
    checkOrigin(request);
    const { action } = await context.params;
    const data = await bodyJson(request);
    if (action === 'login') return await login(request, data);
    if (!isAdmin(request)) throw new HttpError(401, 'login');
    if (action === 'logout') {
      const response = json({ ok: true });
      response.cookies.set(ADMIN_COOKIE, '', cookie(0));
      return response;
    }
    if (action === 'create') {
      const parsed = createSchema.safeParse(data);
      if (!parsed.success) throw new HttpError(422, 'dados_invalidos');
      if (parsed.data.jobDescription ? !await remainingRiddles() : !await remainingScenarios()) throw new HttpError(409, 'banco_esgotado');
      const secret = token();
      const { name, profile, jobDescription, hours } = parsed.data;
      const expiresAt = hours === null ? null : new Date(Date.now() + hours * 3600_000);
      const artifact = await invitation(secret, expiresAt);
      const { rows: [row] } = await db().query(
        'INSERT INTO public_invites(label,profile,invite_hash,invite_secret,expires_at,job_description) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
        [name, profile, hash(secret), seal(secret), expiresAt, jobDescription]);
      return json({ ...artifact, id: row.id }, 201);
    }
    if (action === 'review') {
      const parsed = reviewSchema.safeParse(data);
      if (!parsed.success) throw new HttpError(422, 'dados_invalidos');
      const { id, notes, scores } = parsed.data;
      const result = await db().query('UPDATE interviews SET reviewer_notes=$2,reviewer_scores=$3 WHERE id=$1', [id, notes, JSON.stringify(scores)]);
      if (!result.rowCount) throw new HttpError(404, 'sessao_indisponivel');
      return json({ ok: true });
    }
    if (action === 'retry') {
      const id = requireId(data?.id);
      const result = await db().query(
        "UPDATE interviews SET status='active',job_failures=0,next_attempt=now() WHERE id=$1 AND status='failed'", [id]);
      if (!result.rowCount) throw new HttpError(409, 'sem_tentativa');
      return json({ ok: true });
    }
    throw new HttpError(404, 'rota');
  } catch (error) {
    return failure(error);
  }
}

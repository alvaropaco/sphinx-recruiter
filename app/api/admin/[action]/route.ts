import { interviewAudio, interviewDetail, listInterviews, reviewable, saveHumanReview } from '../../../../lib/admin-interviews';
import { requestDeletion } from '../../../../lib/interview-retention';
import { activate, changeTeam, principal, recruitingLogin, revokeSession, selectCompany, team } from '../../../../lib/recruiting-auth';
import QRCode from 'qrcode';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { configuration } from '../../../../lib/config';
import { db, LEGACY_COMPANY, transaction, withCompany } from '../../../../lib/db';
import { remainingRiddles, remainingScenarios } from '../../../../lib/interviews';
import { ADMIN_COOKIE, bodyJson, checkOrigin, cookie, equivalent, failure, hash, HttpError, json, makeAdminSession, seal, token, unseal } from '../../../../lib/security';
import { JOB_CRITERIA } from '../../../../lib/shared';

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
    const { action } = await context.params;
    const member = await principal(request, action === 'team' || action === 'delete');
    return await withCompany(member.company.id, async () => {
      if (action === 'workspace') return json({ company: member.company, memberships: member.memberships, configurable: configuration().configurable });
      if (action === 'team') return json({ members: await team() });
      if (action === 'list') return json(await listInterviews());
      const id = requireId(request.nextUrl.searchParams.get('id'));
      if (action === 'audio') {
        const resource = await reviewable(id);
        const stage = Number(request.nextUrl.searchParams.get('stage'));
        if (!Number.isInteger(stage) || stage<1 || stage>(resource.flow_version === 3 ? 10 : 5)) throw new HttpError(400, 'dados_invalidos');
        const segment = resource.flow_version === 3 ? '' : requireId(request.nextUrl.searchParams.get('segment'));
        const recording = await interviewAudio(id, stage, segment, resource.flow_version);
        return new NextResponse(new Uint8Array(recording), { headers: {
          'Content-Type': 'audio/wav', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
          'Content-Disposition': 'inline; filename="resposta.wav"',
        } });
      }
      if (action === 'detail') return json(await interviewDetail(id));
      if (action === 'invite') {
        const { rows: [row] } = await db().query(
          `SELECT invite_secret,expires_at FROM public_invites WHERE id=$1 AND (expires_at IS NULL OR expires_at>now())
           UNION ALL
           SELECT invite_secret,expires_at FROM interviews WHERE id=$1 AND status='pending' AND (expires_at IS NULL OR expires_at>now())`, [id]);
        if (!row?.invite_secret) throw new HttpError(404, 'convite_indisponivel');
        return json(await invitation(unseal(row.invite_secret), row.expires_at));
      }
      throw new HttpError(404, 'rota');
    });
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
    if (action === 'login') {
      if (configuration().mock && process.env.ENABLE_LEGACY_TEST_LOGIN === 'true' && !(data && typeof data === 'object' && 'email' in data))
        return await withCompany(LEGACY_COMPANY, () => login(request, data));
      return await recruitingLogin(data);
    }
    if (action === 'activate') return await activate(request, data);
    if (action === 'logout') return await revokeSession(request);
    if (action === 'select_company') return await selectCompany(request, data);
    const member = await principal(request, action === 'team' || action === 'delete');
    return await withCompany(member.company.id, async () => {
      if (action === 'team') return await changeTeam(member, data);
      if (action === 'delete') {
        await requestDeletion(requireId(data?.id));
        return json({ ok: true }, 202);
      }
      if (action === 'decision') {
        const review = z.object({ id: identifier, disposition: z.enum(['advance','hold','decline']), notes: z.string().max(6000) }).safeParse(data);
        if (!review.success || !member.id) throw new HttpError(422, 'dados_invalidos');
        await saveHumanReview(review.data.id, member.id, review.data.disposition, review.data.notes);
        return json({ ok: true });
      }
      if (action === 'create') {
        if (member.company.id !== LEGACY_COMPANY) throw new HttpError(403, 'permissao');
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
        if ((await reviewable(id)).flow_version === 3) throw new HttpError(422, 'dados_invalidos');
        const result = await db().query('UPDATE interviews SET reviewer_notes=$2,reviewer_scores=$3 WHERE id=$1', [id, notes, JSON.stringify(scores)]);
        if (!result.rowCount) throw new HttpError(404, 'sessao_indisponivel');
        return json({ ok: true });
      }
      if (action === 'retry') {
        const id = requireId(data?.id);
        if ((await reviewable(id)).flow_version === 3) {
          const result = await db().query("UPDATE interview_jobs SET result=NULL,attempts=0,available_at=now() WHERE company_id=sphinx_company() AND interview_id=$1 AND result='failed'", [id]);
          if (!result.rowCount) throw new HttpError(409, 'sem_tentativa');
          await db().query("UPDATE interviews SET assessment_status='pending' WHERE company_id=sphinx_company() AND id=$1 AND assessment_status='failed'", [id]);
          return json({ ok:true });
        }
        const result = await db().query(
          "UPDATE interviews SET status='active',job_failures=0,next_attempt=now() WHERE id=$1 AND status='failed'", [id]);
        if (!result.rowCount) throw new HttpError(409, 'sem_tentativa');
        return json({ ok: true });
      }
      throw new HttpError(404, 'rota');
    });
  } catch (error) {
    return failure(error);
  }
}

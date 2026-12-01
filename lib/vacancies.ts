import QRCode from 'qrcode';
import { db, transaction } from './db';
import { configuration } from './config';
import { hash, HttpError, seal, token, unseal } from './security';
import { presentation, publicPresentation, validatePresenter } from './presentation';
import { getRiddle } from './riddles';
import type { VacancyDefinition } from './vacancy-schema';

export async function listVacancies() {
  const { rows } = await db().query(
    `SELECT v.id,v.draft,v.draft_version,v.status,v.published_id,
      (SELECT jsonb_build_object('id',i.id,'expiresAt',i.expires_at) FROM public_invites i
       WHERE i.company_id=v.company_id AND i.vacancy_id=v.id AND (i.expires_at IS NULL OR i.expires_at>now())
       ORDER BY i.created_at DESC LIMIT 1) AS invite
     FROM vacancies v WHERE v.company_id=sphinx_company() ORDER BY v.created_at DESC`);
  return rows;
}

export async function saveVacancy(id: string | undefined, version: number | undefined, draft: VacancyDefinition, publish: boolean) {
  const badRiddle = draft.questions.findIndex(q => q.source === 'riddle' && !getRiddle(q.riddleId ?? null));
  if (badRiddle >= 0) throw new HttpError(422, 'enigma_indisponivel');
  return transaction(async client => {
    await validatePresenter(draft.avatar, draft.voice, client);
    const definition = JSON.stringify(draft);
    let current: { id: string; draft_version: number; status: string };
    if (id) {
      const { rows: [row] } = await client.query('SELECT id,draft_version,status FROM vacancies WHERE company_id=sphinx_company() AND id=$1 FOR UPDATE', [id]);
      if (!row) throw new HttpError(404, 'vaga_indisponivel');
      if (row.draft_version !== version) throw new HttpError(409, 'versao_desatualizada');
      current = row;
    } else {
      const result = await client.query('INSERT INTO vacancies(draft,draft_version) VALUES ($1,0) RETURNING id,draft_version,status', [definition]);
      current = result.rows[0];
    }
    let published: string | null = null;
    if (publish) {
      const result = await client.query('INSERT INTO vacancy_revisions(vacancy_id,definition) VALUES ($1,$2) RETURNING id', [current.id, definition]);
      published = result.rows[0].id;
    }
    const { rows: [row] } = await client.query(`UPDATE vacancies SET draft=$2,draft_version=draft_version+1,
      published_id=coalesce($3,published_id),status=CASE WHEN $3::uuid IS NULL THEN status ELSE 'open' END
      WHERE id=$1 AND company_id=sphinx_company() RETURNING id,draft_version,status,published_id`, [current.id, definition, published]);
    return row;
  });
}

export async function previewVacancy(draft: VacancyDefinition) {
  await validatePresenter(draft.avatar, draft.voice);
  const company = await presentation();
  const config = { ...company.published, avatar: draft.avatar ?? company.published.avatar, voice: draft.voice ?? company.published.voice };
  const questions = draft.questions.map(({ id, label, mode, seconds, prompt, riddleId, source }) => ({
    id, label, mode, seconds, prompt: source === 'riddle' ? getRiddle(riddleId ?? null)?.question ?? '' : prompt,
  }));
  return { room: await publicPresentation(config), questions, voice: config.voice };
}

export async function closeVacancy(id: string) {
  return transaction(async client => {
    const { rowCount } = await client.query("UPDATE vacancies SET status='closed' WHERE company_id=sphinx_company() AND id=$1", [id]);
    if (!rowCount) throw new HttpError(404, 'vaga_indisponivel');
  });
}

export async function vacancyInvite(id: string, hours?: number | null) {
  const invite = await transaction(async client => {
    const { rows: [vacancy] } = await client.query(`SELECT v.id,v.status,r.definition->>'title' AS title FROM vacancies v
      JOIN vacancy_revisions r ON r.id=v.published_id WHERE v.company_id=sphinx_company() AND v.id=$1 FOR UPDATE OF v`, [id]);
    if (!vacancy || vacancy.status !== 'open') throw new HttpError(404, 'vaga_indisponivel');
    if (hours === undefined) {
      const { rows: [existing] } = await client.query(`SELECT id,invite_secret,expires_at FROM public_invites
        WHERE company_id=sphinx_company() AND vacancy_id=$1 AND (expires_at IS NULL OR expires_at>now())
        ORDER BY created_at DESC LIMIT 1`, [id]);
      if (!existing) throw new HttpError(404, 'convite_indisponivel');
      return { id: existing.id, secret: unseal(existing.invite_secret), expiresAt: existing.expires_at };
    }
    const secret = token();
    const { rows: [created] } = await client.query(`INSERT INTO public_invites(label,invite_hash,invite_secret,expires_at,vacancy_id)
      VALUES ($1,$2,$3,CASE WHEN $4::int IS NULL THEN NULL ELSE now()+make_interval(hours=>$4) END,$5)
      RETURNING id,expires_at`, [vacancy.title, hash(secret), seal(secret), hours, id]);
    return { id: created.id, secret, expiresAt: created.expires_at };
  });
  const link = configuration().origin + '/entrevista#' + invite.secret;
  return { id: invite.id, link, qr: await QRCode.toDataURL(link, { width: 336, margin: 4, errorCorrectionLevel: 'M' }), expiresAt: invite.expiresAt };
}

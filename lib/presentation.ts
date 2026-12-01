import type { PoolClient } from 'pg';
import { db, transaction } from './db';
import { configuration } from './config';
import { accessiblePalette, defaultPresentation, presentationSchema, type Presentation } from './presentation-schema';
import { hash, HttpError } from './security';
import { createHmac, timingSafeEqual } from 'node:crypto';

type Queries = ReturnType<typeof db>;

export async function presentation(client: Queries = db(), lock = false) {
  const { rows: [row] } = await client.query(
    `SELECT c.id,c.name,c.presentation_id,c.presentation_version,c.presentation_draft,c.policy_id,
       p.config,policy.notice,policy.retention_days,policy.provider_profile
     FROM companies c LEFT JOIN presentation_revisions p ON p.company_id=c.id AND p.id=c.presentation_id
     LEFT JOIN company_policies policy ON policy.company_id=c.id AND policy.id=c.policy_id
     WHERE c.id=sphinx_company() AND c.active ${lock ? 'FOR SHARE OF c' : ''}`);
  if (!row) throw new HttpError(404, 'empresa_indisponivel');
  return { ...row, published: presentationSchema.parse(row.config ?? defaultPresentation(row.name)) } as {
    id: string; name: string; presentation_id: string | null; presentation_version: number; presentation_draft: Presentation | null;
    policy_id: string; notice: string; retention_days: number | null; provider_profile: Record<string, unknown>; published: Presentation;
  };
}

export async function presentationChoices() {
  const [avatars, voices] = await Promise.all([
    db().query('SELECT id,name FROM company_avatars WHERE company_id=sphinx_company() AND active ORDER BY name'),
    db().query('SELECT id,name FROM company_voices WHERE company_id=sphinx_company() AND active ORDER BY name'),
  ]);
  return { avatars: [{ id: 'sphinx', name: 'Esfinge' }, { id: 'sentinel', name: 'Sentinela' }, ...avatars.rows],
    voices: [{ id: 'default', name: 'Voz padrão' }, ...voices.rows] };
}

export async function validatePresenter(avatar: string | null | undefined, voice: string | null | undefined, client: Queries = db()) {
  if (avatar && !['sphinx','sentinel'].includes(avatar) &&
      !(await client.query('SELECT 1 FROM company_avatars WHERE company_id=sphinx_company() AND id=$1 AND active', [avatar])).rowCount)
    throw new HttpError(422, 'avatar_indisponivel');
  if (voice && voice !== 'default' &&
      !(await client.query('SELECT 1 FROM company_voices WHERE company_id=sphinx_company() AND id=$1 AND active', [voice])).rowCount)
    throw new HttpError(422, 'voz_indisponivel');
}

export async function savePresentation(value: Presentation, version: number, publish: boolean) {
  if (!accessiblePalette(value))
    throw new HttpError(422, 'contraste');
  return transaction(async client => {
    const { rows: [company] } = await client.query('SELECT presentation_version FROM companies WHERE id=sphinx_company() FOR UPDATE');
    if (company.presentation_version !== version) throw new HttpError(409, 'versao_desatualizada');
    await validatePresenter(value.avatar, value.voice, client);
    if (value.logo && !(await client.query("SELECT 1 FROM presenter_assets WHERE company_id=sphinx_company() AND id=$1 AND mime LIKE 'image/%'", [value.logo])).rowCount)
      throw new HttpError(422, 'logo_indisponivel');
    let revision: string | null = null;
    if (publish) {
      const inserted = await client.query('INSERT INTO presentation_revisions(config) VALUES ($1) RETURNING id', [JSON.stringify(value)]);
      revision = inserted.rows[0].id;
    }
    await client.query(`UPDATE companies SET presentation_draft=$1,presentation_version=presentation_version+1,
      presentation_id=coalesce($2,presentation_id) WHERE id=sphinx_company()`, [JSON.stringify(value), revision]);
    return { version: version + 1, preview: value, published: publish };
  });
}

function assetSignature(id: string, inviteDigest: string, browserDigest: string, expiry: number) {
  return createHmac('sha256', configuration().sessionSecret).update(['asset-v1',id,inviteDigest,browserDigest,expiry].join(':')).digest('hex');
}
export function assetUrl(id: string, digest?: string, browser?: string) {
  const base = '/api/presentation/assets/' + id;
  if (!digest || !browser) return base;
  const expiry = Math.floor(Date.now() / 1000) + 900;
  return base + '?' + new URLSearchParams({ grant: assetSignature(id, digest, hash(browser), expiry), expiry: String(expiry), invite: digest });
}
export function validAssetGrant(id: string, digest: string, browser: string, expiry: number, grant: string) {
  const now = Math.floor(Date.now() / 1000);
  return /^[a-f0-9]{64}$/.test(grant) && /^[a-f0-9]{64}$/.test(digest) && Number.isSafeInteger(expiry) && expiry >= now && expiry <= now + 900 &&
    timingSafeEqual(Buffer.from(grant, 'hex'), Buffer.from(assetSignature(id, digest, hash(browser), expiry), 'hex'));
}

export async function publicPresentation(config: Presentation, client: Queries = db(), digest?: string, browser?: string) {
  const avatar = config.avatar === 'sentinel' || config.avatar === 'sphinx' ? config.avatar : 'custom';
  const { rows: [asset] } = avatar === 'custom' ? await client.query(
    'SELECT model_id,poster_id FROM company_avatars WHERE company_id=sphinx_company() AND id=$1', [config.avatar]) : { rows: [] };
  const { voice: _voice, logo, ...publicConfig } = config;
  return { ...publicConfig, avatar, logo: logo ? assetUrl(logo, digest, browser) : null,
    model: asset ? assetUrl(asset.model_id, digest, browser) : null,
    poster: asset ? assetUrl(asset.poster_id, digest, browser) : null };
}

export async function readPresentationAsset(client: PoolClient, id: string) {
  return (await client.query<{ mime: string; bytes: Buffer }>(
    'SELECT mime,bytes FROM presenter_assets WHERE company_id=sphinx_company() AND id=$1', [id])).rows[0];
}

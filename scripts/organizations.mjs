import pg from 'pg';
import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { imageMime, validateAvatar } from './presenter-assets.mjs';

const [operation, slug, ...args] = process.argv.slice(2);
const allowed = ['create','activate','voice','avatar','policy'];
const origin = new URL(process.env.APP_URL || 'http://localhost:3000').origin;
if (!allowed.includes(operation) || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug || '') || slug.length > 64 ||
    !process.env.MIGRATION_DATABASE_URL) throw new Error('Comando inválido. Use create, activate, voice, avatar ou policy com o slug da empresa.');
if (operation === 'create' && process.env.ENABLE_EXTERNAL_COMPANIES !== 'true') throw new Error('O provisionamento de empresas está desativado.');

const client = new pg.Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
await client.connect();
let link;
try {
  await client.query('BEGIN');
  const { rows: [existing] } = await client.query('SELECT id,name,policy_id FROM companies WHERE slug=$1 FOR UPDATE', [slug]);
  if (operation === 'create' && existing) throw new Error('Empresa já cadastrada.');
  if (operation !== 'create' && !existing) throw new Error('Empresa indisponível.');
  let company = existing;
  if (operation === 'create') {
    const [name] = args;
    if (!name?.trim() || name.length > 150) throw new Error('Nome inválido.');
    const { rows: [created] } = await client.query('INSERT INTO companies(name,slug) VALUES ($1,$2) RETURNING id,name', [name.trim(),slug]);
    company = created;
  }
  if (operation === 'create' || operation === 'policy') {
    const [days, file] = operation === 'create' ? args.slice(2) : args;
    const retention = Number(days);
    if (!Number.isInteger(retention) || retention < 1 || retention > 3650 || !file) throw new Error('Política de retenção inválida.');
    const profile = JSON.parse(await readFile(file,'utf8'));
    if (profile.verified !== true || typeof profile.deleteConversations !== 'boolean' ||
        !Number.isInteger(profile.backupDays) || profile.backupDays < 1 || profile.backupDays > retention ||
        typeof profile.notice !== 'string' || profile.notice.trim().length < 20 || profile.notice.length > 1400)
      throw new Error('Use um perfil de provedores verificado com prazo de backup e aviso ao candidato.');
    const notice = 'Usamos seu e-mail para contato. Respostas em voz são gravadas e processadas por IA para revisão da equipe. ' + profile.notice.trim();
    const { rows: [policy] } = await client.query(`INSERT INTO company_policies(company_id,notice,retention_days,provider_profile,backup_days)
      VALUES ($1,$2,$3,$4,$5) RETURNING id`, [company.id,notice,retention,JSON.stringify({ deleteConversations: profile.deleteConversations }),profile.backupDays]);
    await client.query('UPDATE companies SET policy_id=$2 WHERE id=$1',[company.id,policy.id]);
    if (operation === 'policy') await client.query(`UPDATE interviews SET retain_until=least(retain_until,claimed_at+make_interval(days=>$2))
      WHERE company_id=$1 AND flow_version=3 AND claimed_at IS NOT NULL`, [company.id,retention]);
  }
  if (operation === 'create') {
    const config = { name: company.name, accent:'#d7e1c3',background:'#141614',welcome:'Bem-vindo à entrevista.',
      closing:'A equipe de recrutamento recebeu suas respostas.', showLogo:true,showName:true,avatar:'sphinx',voice:'default',appearance:'natural' };
    const { rows: [revision] } = await client.query('INSERT INTO presentation_revisions(company_id,config) VALUES ($1,$2) RETURNING id', [company.id,JSON.stringify(config)]);
    await client.query('UPDATE companies SET presentation_id=$2 WHERE id=$1',[company.id,revision.id]);
  }
  if (operation === 'create' || operation === 'activate') {
    const email = (operation === 'create' ? args[1] : args[0])?.toLowerCase();
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('E-mail inválido.');
    const secret = randomBytes(32).toString('base64url');
    const digest = createHash('sha256').update(secret).digest('hex');
    await client.query('UPDATE recruiting_activations SET consumed_at=now() WHERE company_id=$1 AND email=$2 AND consumed_at IS NULL',[company.id,email]);
    await client.query(`INSERT INTO recruiting_activations(digest,company_id,email,role,expires_at)
      VALUES ($1,$2,$3,'administrator',now()+interval '24 hours')`,[digest,company.id,email]);
    link = origin + '/admin#activate=' + secret;
  }
  if (operation === 'voice') {
    const [name,voice,agent,version] = args;
    if (!name?.trim() || name.length > 120 || !/^[A-Za-z0-9_-]{8,128}$/.test(voice || '') ||
      !/^agent_[A-Za-z0-9_-]{8,128}$/.test(agent || '') || !/^[A-Za-z0-9_-]{8,128}$/.test(version || '')) throw new Error('Voz inválida.');
    await client.query('INSERT INTO company_voices(company_id,name,voice_id,agent_id,version_id) VALUES ($1,$2,$3,$4,$5)',[company.id,name,voice,agent,version]);
  }
  if (operation === 'avatar') {
    const [name, modelPath, posterPath] = args;
    if (!name?.trim() || name.length > 120 || !modelPath || !posterPath) throw new Error('Avatar inválido.');
    const [model,poster] = await Promise.all([readFile(modelPath),readFile(posterPath)]);
    validateAvatar(model);
    const type = imageMime(poster);
    const { rows } = await client.query(`INSERT INTO presenter_assets(company_id,mime,bytes)
      VALUES ($1,'model/gltf-binary',$2),($1,$3,$4) RETURNING id`,[company.id,model,type,poster]);
    await client.query('INSERT INTO company_avatars(company_id,name,model_id,poster_id) VALUES ($1,$2,$3,$4)',[company.id,name,rows[0].id,rows[1].id]);
  }
  await client.query('COMMIT');
} catch (error) {
  await client.query('ROLLBACK');
  if (error.code) throw new Error('Operação de provisionamento não concluída.');
  throw error;
} finally {
  await client.end();
}
console.log(link || 'Configuração salva.');

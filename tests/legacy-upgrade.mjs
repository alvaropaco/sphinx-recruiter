import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHmac,randomBytes } from 'node:crypto';
import pg from 'pg';
import { request } from 'playwright';
import { prepareApplication,startApplication,stopApplication } from './helpers/application.mjs';
import { applyLegacyMigrations } from './helpers/postgres.mjs';
import { seedLegacy } from './fixtures/legacy-data.mjs';
import { admin,candidate,context,response,seedActivation } from './helpers/white-label.mjs';

const { APP_URL, MIGRATION_DATABASE_URL, DATABASE_URL, SESSION_SECRET }=process.env;
assert.ok(APP_URL && DATABASE_URL && MIGRATION_DATABASE_URL && SESSION_SECRET && process.env.PROVIDER_MODE==='mock');
const owner=new pg.Client({connectionString:MIGRATION_DATABASE_URL});
const clients=[];
let server;
try {
  await owner.connect();
  await applyLegacyMigrations(owner);
  const fixtures=await seedLegacy(owner);
  await promisify(execFile)(process.execPath,['scripts/migrate.mjs']);
  const {rows:[ownerCompany]}=await owner.query("SELECT id FROM companies WHERE slug='0xai'");
  const existing=await owner.query('SELECT id,company_id,browser_hash,flow_version FROM interviews ORDER BY flow_version');
  assert.deepEqual(existing.rows.map(row => [row.id,row.company_id,row.flow_version]),fixtures.map(f => [f.id,ownerCompany.id,f.version]));
  await prepareApplication();
  server=await startApplication(new URL(APP_URL),{ ENABLE_CONFIGURABLE_INTERVIEWS:'false' });
  const home=await fetch(APP_URL);
  assert.match(await home.text(),/<main class="sphinx-home"/);
  for (const fixture of fixtures) {
    const bound=await request.newContext({baseURL:APP_URL,extraHTTPHeaders:{ Origin:APP_URL },
      storageState:{origins:[],cookies:[{name:'sphinx_browser',value:fixture.browser,domain:'127.0.0.1',path:'/',expires:-1,httpOnly:true,secure:false,sameSite:'Strict'}]}});
    clients.push(bound);
    const state=await candidate(bound,fixture.token,'state');
    assert.equal(state.id,fixture.id);
    assert.equal(state.status,fixture.version===1 ? 'active' : 'completed');
    if (fixture.version===1) assert.equal(state.deadline,fixture.deadline.getTime());
  }
  const named=await context(APP_URL);
  clients.push(named);
  const token=await seedActivation(owner,ownerCompany.id,'legacy-admin@example.test');
  await admin(named,'activate',{token,password:'Legacy administrator recovery 82'});
  const historical=await admin(named,'detail?id='+fixtures[1].id);
  const segment=historical.recordings[0].segment;
  const recording=await response(named.get(`/api/admin/audio?id=${fixtures[1].id}&stage=1&segment=${segment}`));
  assert.equal((await recording.body()).length,46);
  const body=(Date.now()+60_000)+'.'+randomBytes(32).toString('base64url');
  const signed=body+'.'+createHmac('sha256',SESSION_SECRET).update('admin-v1:'+body).digest('base64url');
  const old=await context(APP_URL);
  clients.push(old);
  await response(old.get('/api/admin/list',{headers:{Cookie:'sphinx_admin='+signed}}),401);
  console.log('✓ Upgraded original migrations, unchanged 0xAI links/deadlines and recording, obsolete shared cookie denied.');
} finally {
  if (server) await stopApplication(server);
  for (const client of clients) await client.dispose();
  await owner.end();
}

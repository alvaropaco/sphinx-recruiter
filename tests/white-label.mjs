import assert from 'node:assert/strict';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { setTimeout as delay } from 'node:timers/promises';
import jsQR from 'jsqr';
import pngjs from 'pngjs';
import { prepareApplication,startApplication,stopApplication } from './helpers/application.mjs';
import { verifyCompanyScope } from './company-scope.mjs';
import { admin,candidate,context,json,response,tokenFrom,vacancy,waitFor } from './helpers/white-label.mjs';

const { APP_URL, MIGRATION_DATABASE_URL, DATABASE_URL }=process.env;
assert.ok(APP_URL && MIGRATION_DATABASE_URL && DATABASE_URL && process.env.PROVIDER_MODE==='mock');
const owner=new pg.Pool({connectionString:MIGRATION_DATABASE_URL});
const root=await mkdtemp(join(tmpdir(),'white-label-qa-'));
const clients=[];
const servers=[];
let browser;
const password='Synthetic test password 8Hq!';
async function fresh() { const client=await context(APP_URL); clients.push(client); return client; }
async function onboard(slug, name, profile) {
  const email=slug+'@example.test';
  const {stdout}=await promisify(execFile)(process.execPath,['scripts/organizations.mjs','create',slug,name,email,'30',profile],
    {env:{...process.env,ENABLE_EXTERNAL_COMPANIES:'true'}});
  const token=tokenFrom(stdout.trim()).split('=')[1];
  const ctx=await fresh();
  await admin(ctx,'activate',{token,password});
  await admin(ctx,'activate',{token,password},404);
  const workspace=await admin(ctx,'workspace');
  assert.equal(workspace.company.name,name);
  return {ctx,company:workspace.company.id,email};
}
async function createVacancy(ctx,draft) {
  const job=await admin(ctx,'vacancies',{action:'save',draft,publish:true});
  const invite=await admin(ctx,'vacancies',{action:'invite',id:job.id,hours:null});
  const qr=pngjs.PNG.sync.read(Buffer.from(invite.qr.split(',')[1],'base64'));
  assert.equal(jsQR(new Uint8ClampedArray(qr.data),qr.width,qr.height)?.data,invite.link);
  return { job, invite, token:tokenFrom(invite.link) };
}
async function start(ctx,invite,email='candidate@example.test') {
  const view=await candidate(ctx,invite,'state');
  assert.equal(view.status,'pending');
  return candidate(ctx,invite,'claim',{email,seen:view.seen});
}

try {
  await verifyCompanyScope(owner,DATABASE_URL);
  await prepareApplication();
  servers.push(await startApplication(new URL(APP_URL),{ENABLE_CONFIGURABLE_INTERVIEWS:'true'}));
  const secondary=new URL(APP_URL);
  secondary.port=String(Number(secondary.port)+1);
  servers.push(await startApplication(secondary,{ENABLE_CONFIGURABLE_INTERVIEWS:'true'}));
  const profile=join(root,'profile.json');
  await writeFile(profile,JSON.stringify({verified:true,deleteConversations:true,backupDays:14,
    notice:'O prazo de retenção desta entrevista de teste é de trinta dias.'}));
  const suffix=randomUUID().slice(0,8);
  const alpha=await onboard('alpha-'+suffix,'Alpha Talent',profile);
  const beta=await onboard('beta-'+suffix,'Beta Hiring',profile);

  const recruiterEmail='recruiter-'+suffix+'@example.test';
  const team=await admin(alpha.ctx,'team',{action:'invite',email:recruiterEmail},201);
  const recruiter=await fresh();
  await admin(recruiter,'activate',{token:tokenFrom(team.link).split('=')[1],password});
  const {members}=await admin(alpha.ctx,'team');
  const recruiterId=members.find(item => item.email===recruiterEmail).id;
  await admin(recruiter,'team',undefined,403);
  await admin(recruiter,'select_company',{id:beta.company},404);
  await admin(recruiter,'presentation',undefined,403);
  await admin(alpha.ctx,'team',{action:'revoke',id:recruiterId});
  await admin(recruiter,'list',undefined,403);
  const sharedAccount=await admin(beta.ctx,'team',{action:'invite',email:alpha.email},201);
  const sharedToken=tokenFrom(sharedAccount.link).split('=')[1];
  const unsigned=await fresh();
  await admin(unsigned,'activate',{token:sharedToken,password},409);
  await admin(alpha.ctx,'activate',{token:sharedToken});
  assert.equal((await admin(alpha.ctx,'workspace')).company.id,beta.company);
  await admin(alpha.ctx,'select_company',{id:alpha.company});
  assert.equal((await admin(alpha.ctx,'workspace')).memberships.length,2);
  console.log('✓ Named accounts, membership revocation, and PostgreSQL tenant isolation.');

  const {rows:[voice]}=await owner.query(`INSERT INTO company_voices(company_id,name,voice_id,agent_id,version_id)
    VALUES ($1,'Alpha voice','test_voice','agent_mock_approval','version_test_1') RETURNING id`,[alpha.company]);
  const {draft:brand,version}=await admin(alpha.ctx,'presentation');
  const mark=pngjs.PNG.sync.write(Object.assign(new pngjs.PNG({width:2,height:2}),{data:Buffer.alloc(16,255)}));
  const logo=await json(alpha.ctx.post('/api/admin/presentation',{data:mark,headers:{'Content-Type':'application/octet-stream'}}),201);
  const updatedBrand={...brand,name:'Alpha Careers',avatar:'sentinel',voice:voice.id,accent:'#c7e8dc',logo:logo.id};
  await admin(alpha.ctx,'presentation',{action:'save',config:{...updatedBrand,background:'#ffffff'},version,publish:true},422);
  await admin(alpha.ctx,'presentation',{action:'save',config:updatedBrand,version,publish:true});
  await response(beta.ctx.get('/api/presentation/assets/'+logo.id),404);
  await response(alpha.ctx.post('/api/admin/presentation',{data:{action:'voice',voice:voice.id}}));
  await admin(beta.ctx,'presentation',{action:'voice',voice:voice.id},422);
  await admin(alpha.ctx,'presentation',{action:'save',config:updatedBrand,version,publish:true},409);

  const draft=vacancy('Support specialist',['written','written','written'],60);
  const example=await createVacancy(alpha.ctx,draft);
  await admin(beta.ctx,'vacancies',{action:'invite',id:example.job.id,hours:null},404);
  await admin(alpha.ctx,'vacancies',{action:'save',draft:{...draft,questions:[{...draft.questions[0],seconds:301}]},publish:true},422);
  assert.equal((await admin(alpha.ctx,'vacancies',{action:'preview',draft})).questions.length,3);
  const c1=await fresh();
  const c2=await fresh();
  const preflight=await candidate(c1,example.token,'state');
  assert.equal(preflight.room.name,'Alpha Careers');
  assert.equal(preflight.room.avatar,'sentinel');
  assert.equal(preflight.needsMic,false);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM interviews WHERE public_invite_id=$1',[example.invite.id])).rows[0].n,0);
  const duplicate=await Promise.all([candidate(c1,example.token,'claim',{email:'a@example.test',seen:preflight.seen}),
    candidate(c1,example.token,'claim',{email:'a@example.test',seen:preflight.seen})]);
  assert.equal(duplicate[0].id,duplicate[1].id);
  const first=duplicate[0];
  await assert.rejects(owner.query(`INSERT INTO interview_jobs(company_id,interview_id,stage,kind) VALUES ($1,$2,1,'assess')`,
    [beta.company,first.id]),{code:'23503'});
  await response(c1.get(preflight.room.logo));
  await response(c2.get(preflight.room.logo),404);
  const oldView=await candidate(c2,example.token,'state');
  const presentationVersion=(await admin(alpha.ctx,'presentation')).version;
  await admin(alpha.ctx,'presentation',{action:'save',config:{...updatedBrand,closing:'Novo encerramento para novas sessões.'},version:presentationVersion,publish:true});
  assert.equal((await candidate(c1,example.token,'state')).room.closing,updatedBrand.closing);
  const changed=vacancy('Support lead',['written','written','written','written','written','oral'],120);
  await admin(alpha.ctx,'vacancies',{action:'save',id:example.job.id,version:example.job.draft_version,draft:changed,publish:true});
  await candidate(c2,example.token,'claim',{email:'b@example.test',seen:oldView.seen},409);
  const other=await start(c2,example.token,'b@example.test');
  assert.notEqual(first.id,other.id);
  assert.equal(other.totalStages,6);
  assert.equal(other.duration,120);
  assert.equal(other.room.closing,'Novo encerramento para novas sessões.');
  assert.equal((await candidate(c1,example.token,'state')).totalStages,3);
  assert.equal((await candidate(c1,example.token,'state')).duration,60);
  await admin(beta.ctx,'detail?id='+first.id,undefined,404);
  await admin(beta.ctx,'decision',{id:first.id,disposition:'advance',notes:''},404);
  await admin(beta.ctx,'delete',{id:first.id},404);
  await admin(alpha.ctx,'vacancies',{action:'close',id:example.job.id});
  await candidate(await fresh(),example.token,'state',{},410);
  assert.equal((await candidate(c1,example.token,'state')).id,first.id);
  const timed=await createVacancy(alpha.ctx,vacancy('Expired-link fixture',['written']));
  const expires=await admin(alpha.ctx,'vacancies',{action:'invite',id:timed.job.id,hours:1});
  const stillBound=await fresh();
  const initial=await start(stillBound,tokenFrom(expires.link));
  await owner.query("UPDATE public_invites SET expires_at=now()-interval '1 second' WHERE id=$1",[expires.id]);
  await candidate(await fresh(),tokenFrom(expires.link),'state',{},410);
  assert.equal((await candidate(stillBound,tokenFrom(expires.link),'state')).id,initial.id);

  console.log('✓ Branding and media scope, vacancy publish, stale notices, QR and pinned sessions.');

  const tenTurns=vacancy('Maximum oral capture',Array.from({length:10},(_,index) => index===5 ? 'oral' : 'written'),300);
  const full=await createVacancy(alpha.ctx,tenTurns);
  const room=await fresh();
  let next=await start(room,full.token);
  async function completeWritten(state) {
    await candidate(room,full.token,'begin',{turn:state.turn});
    return candidate(room,full.token,'finish',{turn:state.turn,text:'Resposta escrita de teste.',revision:1});
  }
  for (let stage=1;stage<=5;stage++) {
    assert.equal(next.stage,stage);
    next=await completeWritten(next);
  }
  const opened=next;
  assert.equal(opened.stage,6);
  assert.equal(opened.mode,'oral');
  const grant=await candidate(room,full.token,'voice_session',{turn:opened.turn});
  assert.equal(grant.voice,voice.id);
  assert.equal(grant.providerId,undefined);
  const began=await candidate(room,full.token,'begin',{turn:opened.turn});
  assert.equal((await candidate(room,full.token,'begin',{turn:opened.turn})).deadline,began.deadline);
  const segment=randomUUID();
  const bytes=Buffer.alloc(64_000,1);
  async function send(part,offset,data=bytes,code=200) {
    return json(room.post('/api/interview',{data,headers:{'Content-Type':'application/octet-stream','x-interview':full.token,
      'x-turn':opened.turn,'x-segment':segment,'x-part':String(part),'x-offset':String(offset)}}),code);
  }
  assert.ok((await send(0,0)).accepted);
  assert.ok((await send(0,0)).duplicate);
  await send(0,0,Buffer.alloc(64_000,2),409);
  await send(1,0,bytes,413);
  for (let part=1;part<150;part++) assert.ok((await send(part,part*32000)).accepted);
  await send(150,4_800_000,bytes,413);
  next=await candidate(room,full.token,'finish',{turn:opened.turn,manifest:[{segment,parts:150}]});
  assert.equal(next.stage,7);
  assert.ok((await send(149,149*32000)).duplicate);
  const playback=await response(alpha.ctx.get('/api/admin/audio?id='+opened.id+'&stage=6'));
  for (let stage=7;stage<=10;stage++) {
    assert.equal(next.stage,stage);
    next=await completeWritten(next);
  }
  assert.equal(next.status,'completed');
  const wav=await playback.body();
  assert.equal(wav.toString('ascii',0,4),'RIFF');
  assert.equal(wav.length,9_600_044);
  await response(beta.ctx.get('/api/admin/audio?id='+opened.id+'&stage=6'),404);
  const detail=await waitFor(async () => {
    const value=await admin(alpha.ctx,'detail?id='+opened.id);
    return value.assessment_status==='complete' && value;
  });
  assert.equal(detail.turns.length,10);
  assert.equal(detail.turns[5].answer_state,'submitted');
  const evidence=Object.values(detail.evaluation)[0];
  assert.ok(detail.turns.find(item=>item.configurable_turn===evidence.turn).response.includes(evidence.evidence));
  await admin(alpha.ctx,'decision',{id:opened.id,disposition:'advance',notes:'Decisão humana após ouvir o áudio.'});
  assert.equal((await admin(alpha.ctx,'detail?id='+opened.id)).decision.disposition,'advance');
  await admin(alpha.ctx,'delete',{id:opened.id},202);
  await admin(alpha.ctx,'detail?id='+opened.id,undefined,404);
  await waitFor(async () => !(await owner.query('SELECT 1 FROM interviews WHERE id=$1',[opened.id])).rowCount);
  const tombstone=await owner.query('SELECT 1 FROM interview_tombstones WHERE interview_id=$1',[opened.id]);
  assert.equal(tombstone.rowCount,1);
  await waitFor(async () => !(await owner.query('SELECT 1 FROM provider_deletions WHERE interview_id=$1',[opened.id])).rowCount);
  const partialJob=await createVacancy(alpha.ctx,vacancy('Grace timeout fixture',['oral']));
  const partialCtx=await fresh();
  const partial=await start(partialCtx,partialJob.token);
  await candidate(partialCtx,partialJob.token,'begin',{turn:partial.turn});
  const partialSegment=randomUUID();
  await response(partialCtx.post('/api/interview',{data:Buffer.alloc(512,1),
    headers:{'Content-Type':'application/octet-stream','x-interview':partialJob.token,'x-turn':partial.turn,
      'x-segment':partialSegment,'x-part':'0','x-offset':'0'}}));
  assert.equal((await candidate(partialCtx,partialJob.token,'finish',{turn:partial.turn,
    manifest:[{segment:partialSegment,parts:2}]})).processing,true);
  await candidate(partialCtx,partialJob.token,'finish',{turn:partial.turn,manifest:[{segment:partialSegment,parts:3}]},409);
  await owner.query("UPDATE turns SET finish_requested_at=now()-interval '26 seconds' WHERE configurable_turn=$1",[partial.turn]);
  await waitFor(async () => (await candidate(partialCtx,partialJob.token,'state')).status==='completed');
  assert.equal((await admin(alpha.ctx,'detail?id='+partial.id)).turns[0].answer_state,'partial');
  console.log('✓ Ten stages, five-minute audio budget, replay, grace expiry, partial recording, assessment, human decision and purge.');

  browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--enable-unsafe-swiftshader']});
  const panel=await browser.newContext();
  const panelPage=await panel.newPage();
  await panelPage.goto(APP_URL+'/admin');
  await panelPage.getByLabel('E-mail',{exact:true}).fill(alpha.email);
  await panelPage.getByLabel('Senha',{exact:true}).fill(password);
  await panelPage.getByRole('button',{name:'Entrar',exact:true}).click();
  await panelPage.getByRole('button',{name:'Vagas',exact:true}).click();
  await panelPage.getByRole('button',{name:'Nova vaga',exact:true}).click();
  await panelPage.getByText('Pergunta 5',{exact:true}).waitFor();
  await panelPage.getByRole('button',{name:'Apresentação',exact:true}).click();
  await panelPage.getByText('Apresentação da empresa',{exact:true}).waitFor();
  await panelPage.getByRole('button',{name:'Prévia da sala',exact:true}).click();
  await panelPage.getByText('Alpha Careers',{exact:true}).waitFor();
  const written=await createVacancy(alpha.ctx,vacancy('Written-only fixture',['written']));
  const writtenContext=await browser.newContext({reducedMotion:'reduce',viewport:{width:390,height:844}});
  const writtenPage=await writtenContext.newPage();
  await writtenPage.addInitScript(() => {
    navigator.mediaDevices.getUserMedia=async () => { throw new Error('Microphone must remain unused'); };
  });
  await writtenPage.goto(written.invite.link);
  await writtenPage.getByRole('button',{name:'Só os necessários'}).click();
  await writtenPage.getByLabel('E-mail para contato').fill('written@example.test');
  await writtenPage.getByLabel('Li o aviso').check();
  await writtenPage.getByRole('button',{name:'Iniciar entrevista'}).click();
  await writtenPage.getByLabel('Sua resposta').fill('Eu registraria o contexto, verificaria a urgência e enviaria uma atualização.');
  await writtenPage.getByRole('button',{name:'Concluir resposta'}).click();
  await writtenPage.getByRole('heading',{name:'Entrevista enviada.'}).waitFor();
  assert.equal(await writtenPage.locator('.presenter-sentinel-fallback').count(),1);

  const voiceRoom=await createVacancy(alpha.ctx,vacancy('Mixed interview fixture',
    Array.from({length:10},(_,index) => index===5 ? 'oral' : 'written')));
  const oralContext=await browser.newContext({permissions:['microphone'],viewport:{width:440,height:860}});
  const oralPage=await oralContext.newPage();
  let abort=true;
  await oralPage.route('**/api/interview',route => abort && route.request().headers()['x-turn'] ? route.abort() : route.continue());
  await oralPage.goto(voiceRoom.invite.link);
  await oralPage.getByRole('button',{name:'Aceitar e continuar'}).click();
  await oralPage.getByLabel('E-mail para contato').fill('oral@example.test');
  await oralPage.getByLabel('Li o aviso').check();
  await oralPage.getByRole('button',{name:'Iniciar entrevista'}).click();
  for (let stage=1;stage<=5;stage++) {
    await oralPage.getByRole('heading',{name:'Etapa de teste '+stage,exact:true}).waitFor();
    await oralPage.getByLabel('Sua resposta').fill('Primeira parte da entrevista.');
    await oralPage.getByRole('button',{name:'Concluir resposta'}).click();
  }
  await oralPage.getByText('Ouvindo você',{exact:true}).waitFor();
  await delay(2900);
  abort=false;
  await oralPage.getByRole('button',{name:'Concluir resposta'}).click();
  for (let stage=7;stage<=10;stage++) {
    await oralPage.getByRole('heading',{name:'Etapa de teste '+stage,exact:true}).waitFor();
    await oralPage.getByLabel('Sua resposta').fill('Continuação após recuperar a gravação.');
    await oralPage.getByRole('button',{name:'Concluir resposta'}).click();
  }
  await oralPage.getByRole('heading',{name:'Entrevista enviada.'}).waitFor();
  const {rows:[saved]}=await owner.query('SELECT id FROM interviews WHERE public_invite_id=$1',[voiceRoom.invite.id]);
  const recorded=await response(alpha.ctx.get('/api/admin/audio?id='+saved.id+'&stage=6'));
  assert.ok((await recorded.body()).length>1024);
  const current=await admin(alpha.ctx,'detail?id='+saved.id);
  assert.equal(current.turns[5].answer_state,'submitted');
  assert.equal(current.turns[9].answer_state,'submitted');
  console.log('✓ Recruiter panel, branded mobile room, written-only microphone bypass, and browser recording recovery.');
} finally {
  await browser?.close();
  for (const server of servers) await stopApplication(server);
  for (const client of clients) await client.dispose();
  await owner.end();
  await rm(root,{recursive:true,force:true});
}

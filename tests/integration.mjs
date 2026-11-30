import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cp, mkdir } from 'node:fs/promises';
import { once } from 'node:events';
import { chromium, devices } from 'playwright';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import jsQR from 'jsqr';
import pngjs from 'pngjs';
import { scenarios } from '../lib/scenarios.ts';

const { APP_URL, DATABASE_URL, ADMIN_PASSWORD, PROVIDER_MODE } = process.env;
assert.ok(APP_URL && DATABASE_URL && ADMIN_PASSWORD && PROVIDER_MODE === 'mock');
const url = new URL(APP_URL);
assert.equal(url.hostname, '127.0.0.1');
const prefix = 'QA-' + Date.now();
const { PNG } = pngjs;
const pool = new pg.Pool({ connectionString: DATABASE_URL });
const servers = new Set();
let browser;

async function start() {
  const child = spawn(process.execPath, ['.next/standalone/server.js'], {
    env: { ...process.env, HOSTNAME: url.hostname, PORT: url.port, NEXT_TELEMETRY_DISABLED: '1' },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  servers.add(child);
  for (let retry = 0; retry < 60; retry++) {
    if (child.exitCode !== null) throw new Error('Servidor terminou durante a inicialização.');
    try {
      if ((await fetch(APP_URL + '/api/health')).ok) return child;
    } catch {}
    await delay(200);
  }
  throw new Error('Health check demorou para responder.');
}

async function stop(child) {
  if (child.exitCode === null) {
    const ended = once(child, 'exit');
    child.kill();
    await ended;
  }
  servers.delete(child);
}

function decode(qr) {
  const png = PNG.sync.read(Buffer.from(qr.split(',')[1], 'base64'));
  return jsQR(new Uint8ClampedArray(png.data), png.width, png.height).data;
}

async function post(context, path, data) {
  return context.request.post(APP_URL + path, { data, headers: { Origin: APP_URL } });
}

async function candidate(context, invite, action, fields = {}) {
  const res = await post(context, '/api/interview', { invite, action, ...fields });
  assert.equal(res.status(), 200, (await res.text()).slice(0, 100));
  return res.json();
}

async function row(id, stage) {
  const { rows } = await pool.query('SELECT * FROM turns WHERE interview_id=$1 AND stage=$2', [id, stage]);
  return rows[0];
}

async function waitFor(work, seconds = 15) {
  const until = Date.now() + seconds * 1000;
  while (Date.now() < until) {
    const value = await work();
    if (value) return value;
    await delay(250);
  }
  throw new Error('Condição não atingida no prazo.');
}

async function finishAudio(page, label) {
  await page.getByRole('button', { name: label, exact: true }).click();
  await page.waitForFunction(() => {
    const audio = document.querySelector('audio');
    if (audio && !audio.paused && audio.playbackRate !== 12) audio.playbackRate = 12;
    return document.body.innerText.includes('Gravando sua resposta') || !!document.querySelector('textarea');
  });
}

async function insertIsRejected(sql, params) {
  await assert.rejects(pool.query(sql, params), { code: '23505' });
}

async function assertSeedSimilarity() {
  const templates = scenarios.flatMap(scenario => [
    scenario.opening, scenario.slack, [scenario.anchor, scenario.change, scenario.followup].join(' '),
  ]);
  const { rows } = await pool.query(`
    SELECT max(similarity(normalize_question(a.text),normalize_question(b.text))) AS maximum
    FROM unnest($1::text[]) WITH ORDINALITY AS a(text,id)
    CROSS JOIN unnest($1::text[]) WITH ORDINALITY AS b(text,id) WHERE a.id<b.id`, [templates]);
  assert.ok(Number(rows[0].maximum) < 0.64, 'as perguntas de reserva devem passar pelo filtro de similaridade');
}

try {
  assert.equal(Number((await pool.query('SELECT count(*) FROM interviews')).rows[0].count), 0,
    'Use um banco de integração descartável e vazio.');
  await assertSeedSimilarity();
  await mkdir('.next/standalone/.next', { recursive: true });
  await cp('.next/static', '.next/standalone/.next/static', { recursive: true });
  await cp('public', '.next/standalone/public', { recursive: true });
  await cp('fixtures', '.next/standalone/fixtures', { recursive: true });
  let server = await start();
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  });
  const admin = await browser.newContext();
  const visitor = await browser.newContext({ ...devices['iPhone 13'], defaultBrowserType: 'chromium', permissions: ['microphone'] });
  const other = await browser.newContext();
  const outsider = await browser.newContext();
  assert.equal((await outsider.request.get(APP_URL + '/api/admin/list')).status(), 401);
  const adminPage = await admin.newPage();
  await adminPage.goto(APP_URL + '/admin');
  await adminPage.getByLabel('Senha').fill(ADMIN_PASSWORD);
  await adminPage.getByRole('button', { name: 'Entrar', exact: true }).click();
  await adminPage.getByRole('heading', { name: 'Entrevistas', exact: true }).waitFor();
  await adminPage.getByRole('button', { name: 'Novo convite', exact: true }).click();
  await adminPage.getByLabel('Nome do convite').fill(prefix + ' Candidata fictícia');
  await adminPage.getByLabel('Contexto profissional').fill('Experiência fictícia em pagamentos');
  await adminPage.getByLabel('Descrição da vaga').fill('Profissional de atendimento que acompanha pagamentos, registra problemas e comunica decisões aos clientes.');
  const creation = adminPage.waitForResponse(response => response.url().endsWith('/api/admin/create'));
  await adminPage.getByRole('button', { name: 'Gerar convite e QR code' }).click();
  const createdJob = await (await creation).json();
  const artifact = adminPage.getByAltText('QR code do convite público');
  const scanned = decode(await artifact.getAttribute('src'));
  assert.equal(scanned, createdJob.link);
  assert.equal(new URL(scanned).pathname, '/entrevista');
  assert.match(new URL(scanned).hash, /^#[A-Za-z0-9_-]{43}$/);
  assert.equal(new URL(scanned).search, '');
  const created = await (await post(admin, '/api/admin/create', {
    name: prefix + ' Legado fictício', profile: 'Experiência fictícia em pagamentos', hours: 48,
  })).json();
  const permanent = await (await post(admin, '/api/admin/create', {
    name: prefix + ' Sem expiração', hours: null,
  })).json();
  assert.equal(permanent.expiresAt, null);
  assert.equal((await (await admin.request.get(APP_URL + '/api/admin/invite?id=' + permanent.id)).json()).link, permanent.link);
  const shared = await (await post(admin, '/api/admin/create', {
    name: prefix + ' Link compartilhado', hours: null,
  })).json();
  const sharedToken = new URL(shared.link).hash.slice(1);
  const sharedA = await browser.newContext();
  const sharedB = await browser.newContext();
  const [pendingA, pendingB] = await Promise.all([
    candidate(sharedA, sharedToken, 'state'),
    candidate(sharedB, sharedToken, 'state'),
  ]);
  assert.equal(pendingA.status, 'pending');
  assert.equal(pendingB.status, 'pending');
  assert.equal((await pool.query('SELECT count(*) FROM interviews WHERE public_invite_id=$1', [shared.id])).rows[0].count, '2');
  const [startedA, startedB] = await Promise.all([
    candidate(sharedA, sharedToken, 'claim', { email: 'pessoa-a@example.test' }),
    candidate(sharedB, sharedToken, 'claim', { email: 'pessoa-b@example.test' }),
  ]);
  assert.equal(startedA.status, 'active');
  assert.equal(startedB.status, 'active');
  assert.notEqual(startedA.id, startedB.id);
  const voice = await candidate(sharedA, sharedToken, 'voice_session', { stage: 1 });
  assert.equal(voice.signedUrl, 'wss://example.test/voice');
  assert.ok(voice.firstMessage.includes((await row(startedA.id, 1)).meeting_script));
  const segment = randomUUID();
  await candidate(sharedA, sharedToken, 'voice_transcript', { stage: 1, segment, event: 1, role: 'agent', text: 'Qual seria sua decisão?' });
  const begun = await candidate(sharedA, sharedToken, 'begin', { stage: 1 });
  const event = { stage: 1, segment, event: 1, text: 'Vou avisar a liderança sobre o caso.' };
  await candidate(sharedA, sharedToken, 'voice_transcript', event);
  await candidate(sharedA, sharedToken, 'voice_transcript', event);
  assert.equal((await pool.query("SELECT count(*) FROM live_transcripts WHERE interview_id=$1 AND role='user'", [startedA.id])).rows[0].count, '1');
  assert.equal((await candidate(sharedA, sharedToken, 'begin', { stage: 1 })).deadline, begun.deadline);
  // Recording upload is idempotent, private, playable as WAV, and survives transcription.
  const audioSegment = randomUUID();
  const pcm = Buffer.from([0, 0, 1, 0, 255, 255, 0, 0]);
  const headers = { Origin: APP_URL, 'Content-Type': 'application/octet-stream', 'X-Recording': 'retained',
    'X-Interview': sharedToken, 'X-Stage': '1', 'X-Segment': audioSegment, 'X-Part': '0', 'X-Sample-Rate': '16000' };
  for (let attempt = 0; attempt < 2; attempt++) {
    const upload = await sharedA.request.post(APP_URL + '/api/interview', { data: pcm, headers });
    assert.equal(upload.status(), 200);
    assert.equal((await upload.json()).accepted, true);
  }
  const audioUrl = APP_URL + '/api/admin/audio?id=' + startedA.id + '&stage=1&segment=' + audioSegment;
  assert.equal((await outsider.request.get(audioUrl)).status(), 401);
  const playback = await admin.request.get(audioUrl);
  assert.equal(playback.status(), 200);
  assert.equal(playback.headers()['content-type'], 'audio/wav');
  const wav = await playback.body();
  assert.equal(wav.subarray(0, 4).toString(), 'RIFF');
  assert.deepEqual(wav.subarray(44), pcm);
  const audioDetail = await (await admin.request.get(APP_URL + '/api/admin/detail?id=' + startedA.id)).json();
  assert.equal(audioDetail.recordings.length, 1);
  await candidate(sharedA, sharedToken, 'finish', { stage: 1 });
  await waitFor(async () => (await row(startedA.id, 1)).processed_at);
  assert.ok((await row(startedA.id, 1)).response.length > 0);
  assert.equal((await pool.query('SELECT count(*) FROM recorded_audio_chunks WHERE interview_id=$1', [startedA.id])).rows[0].count, '1');
  assert.equal((await admin.request.get(audioUrl)).status(), 200);

  assert.equal((await (await admin.request.get(APP_URL + '/api/admin/invite?id=' + shared.id)).json()).link, shared.link);
  await sharedA.close();
  await sharedB.close();
  console.log('✓ Link público pode ser aberto por pessoas em navegadores distintos.');
  console.log('✓ Login privado e QR decodificado pela imagem.');

  const second = await (await post(admin, '/api/admin/create', {
    name: prefix + ' Segundo fictício', profile: 'Experiência fictícia em pagamentos', hours: 2,
  })).json();
  const secondToken = new URL(second.link).hash.slice(1);
  await candidate(other, secondToken, 'state');
  second.id = (await pool.query('SELECT id FROM interviews WHERE public_invite_id=$1', [second.id])).rows[0].id;
  const page = await visitor.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(created.link);
  await page.getByRole('heading', { name: 'Antes de começar' }).waitFor();
  created.id = (await pool.query('SELECT id FROM interviews WHERE public_invite_id=$1', [created.id])).rows[0].id;
  await page.getByRole('button', { name: 'Ativar microfone' }).click();
  await page.getByRole('meter').waitFor();
  await page.getByLabel('Seu e-mail para contato').fill('candidata@example.test');
  await page.getByRole('checkbox').check();
  const interviewApi = '**/api/interview';
  await page.route(interviewApi, route => {
    if (route.request().postDataJSON()?.action !== 'speech') return route.continue();
    return route.fulfill({ status: 503, json: { error: 'servico_voz_indisponivel' } });
  });
  await Promise.all([page.getByRole('button', { name: 'Iniciar entrevista' }).click(), candidate(other, secondToken, 'claim', { email: 'segundo@example.test' })]);
  await page.getByRole('alert').filter({ hasText: 'O serviço de voz está indisponível.' }).waitFor();
  assert.equal((await row(created.id, 1)).deadline, null);
  await visitor.setOffline(true);
  await page.getByRole('status').filter({ hasText: 'Sem conexão.' }).waitFor();
  assert.equal(await page.getByText('O navegador tentará enviar o que foi capturado', { exact: false }).count(), 0);
  await visitor.setOffline(false);
  await page.unroute(interviewApi);
  await page.getByRole('button', { name: 'Carregar áudio' }).click();
  await page.getByRole('button', { name: 'Ouvir a entrevista' }).waitFor();
  await page.route('**/api/health', route => route.abort());
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    window.dispatchEvent(new Event('offline'));
  });
  await waitFor(async () => !(await page.getByRole('button', { name: 'Ouvir a entrevista' }).isEnabled()));
  await page.unroute('**/api/health');
  await waitFor(async () => page.getByRole('button', { name: 'Ouvir a entrevista' }).isEnabled());
  assert.equal((await row(created.id, 1)).deadline, null);
  await page.evaluate(() => { delete navigator.onLine; });
  console.log('✓ Falha no serviço de voz, reconexão e sinal offline incorreto mantêm o prazo intacto.');
  const token = new URL(created.link).hash.slice(1);
  assert.equal((await post(outsider, '/api/interview', { action: 'state', invite: token })).status(), 200);
  const assigned = (await pool.query('SELECT id,scenario_signature FROM interviews WHERE id = ANY($1::uuid[])', [[created.id, second.id]])).rows;
  assert.equal(new Set(assigned.map(item => item.scenario_signature)).size, 2);
  assert.equal((await (await admin.request.get(APP_URL + '/api/admin/detail?id=' + created.id)).json()).candidate_email, 'candidata@example.test');
  await insertIsRejected('UPDATE interviews SET scenario_signature=$2 WHERE id=$1', [second.id, assigned.find(item => item.id === created.id).scenario_signature]);
  const initialFirst = await row(created.id, 1);
  assert.equal(initialFirst.deadline, null);
  assert.ok(!(await page.locator('body').innerText()).includes(initialFirst.meeting_script));
  await insertIsRejected('UPDATE turns SET question=$2 WHERE interview_id=$1 AND stage=1', [
    second.id, initialFirst.question.toUpperCase().replace(/[.,?!]/g, '   '),
  ]);
  console.log('✓ Reserva simultânea, restrições de unicidade e bloqueio em outro navegador.');

  await finishAudio(page, 'Ouvir a entrevista');
  const first = await row(created.id, 1);
  assert.equal(first.deadline - first.opened_at, 90000);
  await waitFor(async () => Number((await pool.query('SELECT count(*) FROM audio_chunks WHERE interview_id=$1 AND stage=1', [created.id])).rows[0].count) > 0);
  await page.reload();
  await page.getByRole('button', { name: 'Retomar microfone' }).click();
  await page.getByText('Gravando sua resposta').waitFor();
  await page.getByRole('button', { name: 'Repetir pergunta', exact: true }).click();
  await page.locator('audio').evaluate(audio => { audio.playbackRate = 12; });
  assert.equal((await row(created.id, 1)).deadline.getTime(), first.deadline.getTime());
  await page.getByRole('button', { name: 'Concluir resposta' }).click();
  await page.getByRole('heading', { name: 'Slack em inglês', exact: true }).waitFor();
  assert.ok((await row(created.id, 1)).response.length > 15);
  assert.equal(Number((await pool.query('SELECT count(*) FROM audio_chunks WHERE interview_id=$1 AND stage=1', [created.id])).rows[0].count), 0);
  console.log('✓ Gravação, descarte do áudio bruto, retomada e repetição com prazo preservado.');

  await finishAudio(page, 'Ouvir a pergunta');
  const slack = page.getByRole('textbox', { name: 'Sua resposta em inglês' });
  const message = 'I’ll notify the lead. I’ll send an update after confirmation.';
  await slack.fill(message);
  await waitFor(async () => (await row(created.id, 2)).draft === message);
  await page.reload();
  await page.getByRole('textbox', { name: 'Sua resposta em inglês' }).waitFor();
  assert.equal(await page.getByRole('textbox', { name: 'Sua resposta em inglês' }).inputValue(), message);
  const deadline = (await row(created.id, 2)).deadline.getTime();
  const excessive = await post(visitor, '/api/interview', {
    invite: token, action: 'draft', stage: 2, revision: Date.now() + 500, text: 'I will check. Please wait. Thanks.',
  });
  assert.equal(excessive.status(), 422);
  await visitor.setOffline(true);
  const finalText = 'I’ll notify the lead. I’ll confirm the next update with you.';
  await page.getByRole('textbox', { name: 'Sua resposta em inglês' }).fill(finalText);
  await delay(Math.max(0, deadline - Date.now() + 1300));
  await visitor.setOffline(false);
  await page.getByRole('heading', { name: 'Mudança de cenário', exact: true }).waitFor({ timeout: 15000 });
  const timed = await row(created.id, 2);
  assert.equal(timed.response, finalText);
  assert.equal(timed.completion_reason, 'timeout');
  assert.equal(timed.deadline.getTime(), deadline);
  assert.ok(timed.submitted_at.getTime() >= deadline);
  const third = await row(created.id, 3);
  assert.equal(third.reference_source, 'meeting');
  assert.ok((await row(created.id, 1)).response.includes(third.reference_quote));
  assert.ok(third.question.includes(third.reference_quote));
  console.log('✓ Limite real de 90 segundos, recuperação offline do texto e terceira pergunta ligada à resposta.');

  await finishAudio(page, 'Ouvir a pergunta');
  await delay(900);
  await page.getByRole('button', { name: 'Concluir resposta' }).click();
  await page.getByRole('heading', { name: 'Entrevista enviada' }).waitFor();
  assert.equal((await pool.query('SELECT count(*) FROM turns WHERE interview_id=$1', [created.id])).rows[0].count, '3');
  assert.equal((await candidate(visitor, token, 'finish', { stage: 3 })).status, 'completed');
  assert.deepEqual(errors, []);

  const detailPath = '/api/admin/detail?id=' + created.id;
  const before = await (await admin.request.get(APP_URL + detailPath)).json();
  assert.equal(before.status, 'completed');
  assert.equal(Object.keys(before.evaluation).length, 5);
  assert.equal(before.turns.length, 3);
  assert.ok(before.evaluation.listening.evidence);
  await adminPage.getByRole('button', { name: 'Atualizar lista' }).click();
  await adminPage.getByRole('button', { name: new RegExp('candidata@example.test') }).click();
  await adminPage.getByRole('heading', { name: 'Avaliação e revisão humana' }).waitFor();
  await adminPage.getByLabel('Sua nota em Decisão de escalonar').selectOption('2');
  await adminPage.getByLabel('Comentários da revisão').fill('Comentário fictício para verificar persistência.');
  await adminPage.getByRole('button', { name: 'Salvar revisão' }).click();
  await adminPage.getByRole('status').filter({ hasText: 'Revisão salva.' }).first().waitFor();

  await stop(server);
  server = await start();
  const after = await (await admin.request.get(APP_URL + detailPath)).json();
  assert.equal(after.reviewer_scores.escalation, 2);
  assert.match(after.reviewer_notes, /verificar persistência/);
  assert.deepEqual(after.turns, before.turns);
  assert.deepEqual(after.evaluation, before.evaluation);
  console.log('✓ Três etapas completas, avaliação e revisão humana preservadas após reiniciar a aplicação.');

  await pool.query("UPDATE turns SET deadline=clock_timestamp()-interval '27 seconds', opened_at=clock_timestamp()-interval '117 seconds' WHERE interview_id=$1 AND stage=1", [second.id]);
  await waitFor(async () => (await row(second.id, 1)).completion_reason === 'timeout');
  await waitFor(async () => (await candidate(other, secondToken, 'state')).stage === 2);
  await candidate(other, secondToken, 'begin', { stage: 2 });
  await candidate(other, secondToken, 'finish', { stage: 2, text: '', revision: Date.now() });
  await waitFor(async () => (await row(second.id, 3))?.reference_source === 'fact');
  console.log('✓ Encerramento automático sem navegador e mudança de cenário pela referência de reserva.');

  // New vacancies use their job description and keep old three-stage interviews intact.
  const jobVisitor = await browser.newContext();
  const jobToken = new URL(createdJob.link).hash.slice(1);
  const jobPending = await candidate(jobVisitor, jobToken, 'state');
  assert.equal(jobPending.totalStages, 5);
  const jobStarted = await candidate(jobVisitor, jobToken, 'claim', { email: 'vaga-ficticia@example.test' });
  assert.equal(jobStarted.status, 'active');
  assert.equal(jobStarted.totalStages, 5);
  const jobRow = (await pool.query('SELECT flow_version,job_description,riddle_id FROM interviews WHERE id=$1', [jobStarted.id])).rows[0];
  assert.equal(jobRow.flow_version, 2);
  assert.match(jobRow.job_description, /atendimento/);
  assert.ok(jobRow.riddle_id);
  for (let stage = 1; stage <= 5; stage++) {
    const current = await candidate(jobVisitor, jobToken, 'state');
    assert.equal(current.stage, stage);
    assert.equal(current.totalStages, 5);
    const credentials = await candidate(jobVisitor, jobToken, 'voice_session', { stage });
    if (stage === 5) assert.ok(!JSON.stringify(credentials).includes('riddle_solution'));
    await candidate(jobVisitor, jobToken, 'begin', { stage });
    if (stage === 2) {
      await candidate(jobVisitor, jobToken, 'finish', { stage, text: 'I will check the status. I will update the client shortly.', revision: Date.now() });
    } else {
      const voicePart = { stage, segment: randomUUID(), event: 1, text: 'Vou verificar o contexto e explicar meu raciocínio antes de decidir.' };
      await candidate(jobVisitor, jobToken, 'voice_transcript', voicePart);
      if (stage >= 4) {
        const headers = { Origin: APP_URL, 'Content-Type': 'application/octet-stream', 'X-Recording': 'retained',
          'X-Interview': jobToken, 'X-Stage': String(stage), 'X-Segment': randomUUID(), 'X-Part': '0', 'X-Sample-Rate': '16000' };
        assert.equal((await (await jobVisitor.request.post(APP_URL + '/api/interview', { data: Buffer.from([0,0,1,0]), headers })).json()).accepted, true);
      }
      await candidate(jobVisitor, jobToken, 'finish', { stage });
    }
    await waitFor(async () => {
      const result = await candidate(jobVisitor, jobToken, 'state');
      return stage === 5 ? result.status === 'completed' : result.stage === stage + 1;
    }, 30);
  }
  const jobDetail = await (await admin.request.get(APP_URL + '/api/admin/detail?id=' + jobStarted.id)).json();
  assert.equal(jobDetail.turns.length, 5);
  assert.ok(jobDetail.riddle_solution);
  assert.ok(jobDetail.evaluation.role_fit && jobDetail.evaluation.logic);
  assert.deepEqual(jobDetail.recordings.map(item => item.stage), [4, 5]);
  await jobVisitor.close();
  console.log('✓ Vaga com descrição, cinco etapas, enigma e áudio preservado.');

  const overdue = await (await post(admin, '/api/admin/create', { name: prefix + ' Convite fictício expirado' })).json();
  await pool.query("UPDATE public_invites SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1", [overdue.id]);
  const expired = await post(outsider, '/api/interview', { action: 'state', invite: new URL(overdue.link).hash.slice(1) });
  assert.equal(expired.status(), 410);
  for (let index = 0; index < scenarios.length - 4; index++) {
    const next = await (await post(admin, '/api/admin/create', { name: prefix + ' Reserva fictícia ' + index })).json();
    const code = new URL(next.link).hash.slice(1);
    await candidate(other, code, 'state');
    assert.equal((await candidate(other, code, 'claim', { email: 'reserva@example.test' })).status, 'active');
  }
  const remaining = await (await admin.request.get(APP_URL + '/api/admin/list')).json();
  assert.equal(remaining.remaining, 0);
  assert.equal((await post(admin, '/api/admin/create', { name: prefix + ' Sem cenário' })).status(), 409);
  console.log('✓ Convite expirado e esgotamento do banco sem reciclagem.');
} finally {
  await browser?.close();
  for (const child of servers) await stop(child);
  await pool.end();
}

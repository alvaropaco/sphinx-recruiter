import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

// Node executes the TypeScript worker directly. Resolve the application's
// extensionless TS imports in the same way as its Next.js build.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'next/server') return next('next/server.js', context);
    try { return next(specifier, context); }
    catch (error) {
      if (error.code === 'ERR_MODULE_NOT_FOUND' && specifier.startsWith('.') && context.parentURL?.endsWith('.ts'))
        return next(specifier + '.ts', context);
      throw error;
    }
  },
});

const { MIGRATION_DATABASE_URL, DATABASE_URL } = process.env;
assert.ok(MIGRATION_DATABASE_URL && DATABASE_URL && process.env.PROVIDER_MODE === 'mock');
const { withCompany } = await import('../lib/db.ts');
const { processConfigurableJobs } = await import('../lib/configurable-work.ts');
const { processRetention, requestDeletion } = await import('../lib/interview-retention.ts');
const owner = new pg.Client({ connectionString: MIGRATION_DATABASE_URL });
await owner.connect();
const scope = randomUUID();
const providerId = 'conv_fixture_' + randomUUID();
let interviewId;
try {
  await owner.query('INSERT INTO companies(id,slug,name) VALUES ($1,$2,$3)', [scope,'worker-'+scope,'Worker test']);
  const { rows: [policy] } = await owner.query(`INSERT INTO company_policies(company_id,notice) VALUES ($1,'Test data') RETURNING id`, [scope]);
  const { rows: [vacancy] } = await owner.query("INSERT INTO vacancies(company_id,draft) VALUES ($1,'{}') RETURNING id", [scope]);
  const { rows: [revision] } = await owner.query("INSERT INTO vacancy_revisions(company_id,vacancy_id,definition) VALUES ($1,$2,'{}') RETURNING id", [scope,vacancy.id]);
  const { rows: [interview] } = await owner.query(`INSERT INTO interviews(company_id,candidate_name,invite_hash,status,flow_version,
    vacancy_id,vacancy_revision_id,policy_id,snapshot) VALUES ($1,'Fixture',$2,'completed',3,$3,$4,$5,'{}') RETURNING id`,
  [scope,randomUUID(),vacancy.id,revision.id,policy.id]);
  interviewId = interview.id;
  await owner.query(`INSERT INTO turns(company_id,interview_id,stage,question,configurable_turn,answer_state)
    VALUES ($1,$2,1,'Fixture',gen_random_uuid(),'submitted')`, [scope,interviewId]);
  await owner.query(`INSERT INTO recorded_audio_chunks(company_id,interview_id,stage,segment,part,sample_rate,bytes,part_offset,capture_order)
    VALUES ($1,$2,1,gen_random_uuid(),0,16000,decode('0100','hex'),0,0)`, [scope,interviewId]);
  await owner.query(`INSERT INTO interview_jobs(company_id,interview_id,stage,kind) VALUES ($1,$2,1,'transcribe')`, [scope,interviewId]);
  await owner.query(`INSERT INTO provider_conversations(company_id,interview_id,stage,id,provider_revision)
    VALUES ($1,$2,1,$3,'verified-test-revision')`, [scope,interviewId,providerId]);

  const start = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const processing = withCompany(scope, () => processConfigurableJobs(async () => {
    start.resolve();
    await finish.promise;
    return 'This provider result must be discarded.';
  }));
  try {
    let startedTimer;
    try {
      await Promise.race([start.promise,processing.then(() => { throw new Error('Worker skipped fixture'); }),
        new Promise((_resolve,reject) => { startedTimer=setTimeout(() => reject(new Error('Worker did not claim fixture')),5000); })]);
    } finally { clearTimeout(startedTimer); }

    await withCompany(scope, () => requestDeletion(interviewId));
    await withCompany(scope, () => processRetention(async id => {
      assert.equal(id, providerId);
      throw new Error('Simulated provider outage');
    }));
    const { rows: [retry] } = await owner.query('SELECT attempts,next_attempt>now() AS delayed FROM provider_deletions WHERE provider_id=$1', [providerId]);
    assert.deepEqual(retry, { attempts:1, delayed:true });
    await withCompany(scope, () => processRetention(async () => assert.fail('Retried before its scheduled time')));
    await owner.query("UPDATE provider_deletions SET next_attempt=now()-interval '1 second' WHERE provider_id=$1", [providerId]);
    let removed = false;
    await withCompany(scope, () => processRetention(async id => {
      assert.equal(id, providerId);
      removed = true;
    }));
    assert.equal(removed, true);
  } finally {
    finish.resolve();
    await processing;
  }
  assert.equal((await owner.query('SELECT id FROM interviews WHERE id=$1', [interviewId])).rowCount, 0);
  assert.equal((await owner.query('SELECT 1 FROM turns WHERE interview_id=$1', [interviewId])).rowCount, 0);
  assert.equal((await owner.query('SELECT 1 FROM provider_deletions WHERE provider_id=$1', [providerId])).rowCount, 0);
  console.log('✓ Provider deletion retries and in-flight transcription cannot restore deleted interviews.');
} finally {
  await owner.query('DELETE FROM provider_deletions WHERE company_id=$1', [scope]);
  await owner.query('DELETE FROM interview_tombstones WHERE company_id=$1', [scope]);
  await owner.query('DELETE FROM interviews WHERE company_id=$1', [scope]);
  await owner.query('DELETE FROM vacancy_revisions WHERE company_id=$1', [scope]);
  await owner.query('DELETE FROM vacancies WHERE company_id=$1', [scope]);
  await owner.query('DELETE FROM company_policies WHERE company_id=$1', [scope]);
  await owner.query('DELETE FROM companies WHERE id=$1', [scope]);
  await owner.end();
  const pool = globalThis.interviewPool;
  if (pool) await pool.end();
}

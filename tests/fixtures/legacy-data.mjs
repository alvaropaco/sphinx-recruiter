import { createHash, randomBytes } from 'node:crypto';

const digest = value => createHash('sha256').update(value).digest('hex');

export async function seedLegacy(client) {
  const browser = randomBytes(32).toString('base64url');
  const fixture = [];
  for (const version of [1, 2]) {
    const token = randomBytes(32).toString('base64url');
    const { rows: [interview] } = await client.query(
      `INSERT INTO interviews(candidate_name,invite_hash,browser_hash,status,flow_version)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      ['Legacy ' + version, digest(token), digest(browser), version === 1 ? 'active' : 'completed', version]);
    const { rows: [turn] } = await client.query(
      `INSERT INTO turns(interview_id,stage,question,deadline) VALUES ($1,1,$2,now()+interval '90 seconds') RETURNING deadline`,
      [interview.id, 'Legacy fixture question ' + version]);
    await client.query(`INSERT INTO recorded_audio_chunks(interview_id,stage,segment,part,sample_rate,bytes)
      VALUES ($1,1,gen_random_uuid(),0,16000,decode('0001','hex'))`, [interview.id]);
    fixture.push({ version, token, browser, id: interview.id, deadline: turn.deadline });
  }
  return fixture;
}

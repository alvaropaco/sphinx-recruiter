import { configuration } from '../../../lib/config';
import { db } from '../../../lib/db';
import { json } from '../../../lib/security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    configuration();
    await db().query('SELECT 1 FROM interviews LIMIT 1');
    return json({ status: 'ok' });
  } catch {
    return json({ status: 'unavailable' }, 503);
  }
}

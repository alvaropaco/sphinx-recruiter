import { identityDb } from '../../../lib/db';
import { json } from '../../../lib/security';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await identityDb().query('SELECT 1');
    return json({ status: 'ok' });
  } catch {
    return json({ status: 'unavailable' }, 503);
  }
}

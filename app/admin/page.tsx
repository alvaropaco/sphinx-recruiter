import { Header } from '../brand';
import { Admin } from './admin';
import '../entrevista/voice-room.css';

export const dynamic = 'force-dynamic';

export default function AdminPage() {
  return <><Header tail={<span className="header-hint">Painel privado</span>} /><Admin legacyTestLogin={process.env.PROVIDER_MODE==='mock' && process.env.ENABLE_LEGACY_TEST_LOGIN==='true'} /></>;
}

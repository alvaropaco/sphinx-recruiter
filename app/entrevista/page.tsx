import { Header } from '../brand';
import { Interview } from './interview';
import { LiveInterview } from './live-interview';

export const dynamic = 'force-dynamic';

export default function InterviewPage() {
  return <><Header tail={<span className="header-hint">Entrevista individual</span>} />{process.env.PROVIDER_MODE === 'live' && process.env.ELEVENLABS_AGENT_ID ? <LiveInterview /> : <Interview />}</>;
}

import { Header } from '../brand';
import { Interview } from './interview';
import { LiveInterview } from './live-interview';
import './voice-room.css';

export const dynamic = 'force-dynamic';

export default function InterviewPage() {
  if (process.env.PROVIDER_MODE === 'live' && process.env.ELEVENLABS_AGENT_ID) return <LiveInterview />;
  return <><Header tail={<span className="header-hint">Entrevista individual</span>} /><Interview /></>;
}

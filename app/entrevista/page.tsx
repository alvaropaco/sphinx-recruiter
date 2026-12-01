import { Header } from '../brand';
import { Interview } from './interview';
import { InterviewEntry } from './interview-entry';
import { LiveInterview } from './live-interview';
import './voice-room.css';

export const dynamic = 'force-dynamic';

export default function InterviewPage() {
  const legacy = process.env.PROVIDER_MODE === 'live' && process.env.ELEVENLABS_AGENT_ID
    ? <LiveInterview /> : <><Header tail={<span className="header-hint">Entrevista individual</span>} /><Interview /></>;
  return <InterviewEntry>{legacy}</InterviewEntry>;
}

import { Header } from '../brand';
import { Interview } from './interview';

export default function InterviewPage() {
  return <><Header tail={<span className="header-hint">Entrevista individual</span>} /><Interview /></>;
}

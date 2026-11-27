import { Header } from '../brand';
import { Admin } from './admin';

export default function AdminPage() {
  return <><Header tail={<span className="header-hint">Painel privado</span>} /><Admin /></>;
}

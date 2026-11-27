import Link from 'next/link';
import { Header, Mark } from './brand';

export default function Home() {
  return <>
    <Header tail={<Link className="quiet-link" href="/admin">Painel privado</Link>} />
    <main className="frame narrow home">
      <section className="card hero">
        <Mark />
        <h1>0xAI Career vetting system</h1>
        <p>Abra o link ou leia o QR code do seu convite para acessar a entrevista.</p>
      </section>
    </main>
  </>;
}

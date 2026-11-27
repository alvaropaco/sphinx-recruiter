import type { Metadata } from 'next';
import './style.css';

export const metadata: Metadata = {
  title: '0xAI Career vetting system',
  description: 'Entrevista de operações e comunicação',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="pt-BR"><body>{children}</body></html>;
}

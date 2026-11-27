import Link from 'next/link';

export function Mark() {
  return <svg className="mark" width="38" height="38" viewBox="0 0 48 48" fill="none" aria-hidden="true">
    <rect width="48" height="48" rx="13" fill="currentColor"/>
    <path d="M11 33 24 13l13 20H11Z" stroke="#111125" strokeWidth="2.5" strokeLinejoin="round"/>
    <path d="M16 26h16M24 13v20" stroke="#111125" strokeWidth="2.5"/>
    <circle cx="24" cy="26" r="3" fill="#111125"/>
  </svg>;
}

export function Header({ tail }: { tail?: React.ReactNode }) {
  return <header className="header"><div className="frame header-body">
    <Link className="brand" href="/"><Mark /><span>0xAI Career vetting system</span></Link>
    {tail}
  </div></header>;
}

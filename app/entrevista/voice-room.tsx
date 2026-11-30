'use client';

import { type ReactNode, type RefObject } from 'react';
import { SphinxAvatar } from './sphinx-avatar';
import type { VoiceConversation } from '@elevenlabs/client';

export function VoiceRoom({ children, conversation, speaking = false, live = false }: {
  children: ReactNode; conversation?: RefObject<VoiceConversation | null>; speaking?: boolean; live?: boolean;
}) {
  return <main className={'voice-room' + (live ? ' voice-room-live' : '')}>
    <h1 className="voice-sr-only">Sala de entrevista com recrutadora IA</h1>
    <div className="voice-orb-space">
      <SphinxAvatar conversation={conversation} speaking={speaking} />
    </div>
    <section className="voice-panel-wrap">{children}</section>
  </main>;
}

export function VoicePanel({ eyebrow, title, children }: { eyebrow: string; title: string; children: ReactNode }) {
  return <div className="voice-panel"><div className="voice-eyebrow"><span />{eyebrow}</div><h2>{title}</h2>{children}</div>;
}

export function MicrophoneIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8" /></svg>;
}

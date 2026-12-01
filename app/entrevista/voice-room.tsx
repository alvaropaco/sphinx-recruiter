'use client';

import { type CSSProperties, type ReactNode, type RefObject } from 'react';
import { Presenter, type PublicPresenter } from './presenter';
import type { VoiceConversation } from '@elevenlabs/client';
import type { MouthCue } from '../../lib/sphinx-motion';

export function VoiceRoom({ children, conversation, mouth, speaking = false, live = false, presentation }: {
  children: ReactNode; conversation?: RefObject<VoiceConversation | null>; speaking?: boolean; live?: boolean; mouth?: RefObject<MouthCue[]>; presentation?: PublicPresenter;
}) {
  return <main className={'voice-room' + (live ? ' voice-room-live' : '') + (presentation ? ' voice-room-branded' : '')}
    style={presentation ? { '--room-accent':presentation.accent,'--room-background':presentation.background } as CSSProperties : undefined}>
    <h1 className="voice-sr-only">Sala de entrevista com recrutadora IA</h1>
    <div className="voice-backdrop">
      <Presenter config={presentation} conversation={conversation} speaking={speaking} mouth={mouth} />
    </div>
    <section className="voice-panel-wrap">
      {presentation && ((presentation.showLogo && presentation.logo) || presentation.showName) && <div className="voice-branded-mark">
        {presentation.showLogo && presentation.logo && <img src={presentation.logo} alt="" />}
        {presentation.showName && <span>{presentation.name}</span>}
      </div>}
      {children}
    </section>
  </main>;
}

export function VoicePanel({ eyebrow, title, children }: { eyebrow: string; title: string; children: ReactNode }) {
  return <div className="voice-panel"><div className="voice-eyebrow"><span />{eyebrow}</div><h2>{title}</h2>{children}</div>;
}

export function MicrophoneIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8" /></svg>;
}

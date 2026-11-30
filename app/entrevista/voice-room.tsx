'use client';

import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import type { VoiceConversation } from '@elevenlabs/client';

export function VoiceRoom({ children, conversation, speaking = false, live = false }: {
  children: ReactNode; conversation?: RefObject<VoiceConversation | null>; speaking?: boolean; live?: boolean;
}) {
  const orb = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    let level = 0;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    function animate() {
      const target = speaking && !reduced.matches ? Math.min(1, (conversation?.current?.getOutputVolume() || 0) * 4) : 0;
      level += (target - level) * (target > level ? .32 : .12);
      orb.current?.style.setProperty('--voice-level', String(level));
      frame = requestAnimationFrame(animate);
    }
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [speaking, conversation]);

  return <main className={'voice-room' + (live ? ' voice-room-live' : '')}>
    <h1 className="voice-sr-only">Sala de entrevista com recrutadora IA</h1>
    <div className="voice-orb-space">
      <div ref={orb} className="candidate-orb" aria-hidden="true">
        <div className="orb-ring orb-ring-outer" /><div className="orb-ring orb-ring-inner" />
        <div className="voice-aura" />
        <div className="voice-shell"><div className="silver-orb">
          <div className="orb-core" />
          <svg className="orb-lines" viewBox="0 0 240 240"><defs><radialGradient id="orb-silver"><stop stopColor="#FFFFFF" stopOpacity=".85" /><stop offset="1" stopColor="#E8E8E4" stopOpacity=".1" /></radialGradient></defs>{Array.from({ length: 46 }, (_, i) => <ellipse key={i} cx="120" cy="120" rx={15 + i * 2.3} ry="111" transform={`rotate(${i * 3.9} 120 120)`} fill="none" stroke="url(#orb-silver)" strokeWidth=".5" />)}</svg>
          <div className="orb-shine" />
        </div></div>
      </div>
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

'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { ConfigurableRoom, roomRequest, type RoomState } from './configurable-room';
import { VoicePanel, VoiceRoom } from './voice-room';

export function InterviewEntry({ children }: { children: ReactNode }) {
  const [entry, setEntry] = useState<{ state: RoomState; invite: string } | null>();
  useEffect(() => {
    let active = true;
    const invite = location.hash.slice(1);
    if (!/^[A-Za-z0-9_-]{43}$/.test(invite)) {
      setEntry(null);
      return;
    }
    void roomRequest<RoomState>(invite,'state').then(state => {
      if (active) setEntry(state.flow===3 ? { state,invite } : null);
    }).catch(() => { if (active) setEntry(null); });
    return () => { active=false; };
  }, []);
  if (entry === undefined) return <VoiceRoom><VoicePanel eyebrow="Entrevista" title="Abrindo sua sala"><p role="status">Verificando o convite…</p></VoicePanel></VoiceRoom>;
  return entry ? <ConfigurableRoom initial={entry.state} invite={entry.invite} /> : children;
}

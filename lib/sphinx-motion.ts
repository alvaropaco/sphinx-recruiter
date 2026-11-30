export type SphinxMotion = { level: number; jawY: number; mouthScale: number; mouthY: number };

// Smooth the agent's actual output level so the jaw opens and closes with speech.
export function sphinxMotion(previous: number, volume: number, speaking: boolean, reducedMotion: boolean): SphinxMotion {
  const target = speaking && Number.isFinite(volume) ? Math.min(1, Math.max(0, volume * 5)) : 0;
  const level = previous + (target - previous) * (target > previous ? .4 : .14);
  const movement = reducedMotion ? level * .35 : level;
  return { level, jawY: -.12 * movement, mouthScale: .018 + .09 * movement, mouthY: -.46 - .045 * movement };
}

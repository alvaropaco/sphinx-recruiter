export type MouthCue = { start: number; end: number; open: number; round: number };
type Alignment = { chars: string[]; char_start_times_ms: number[]; char_durations_ms: number[] };

export function mouthCues(alignment: Alignment, playback: number): MouthCue[] {
  return alignment.chars.flatMap((letter, index) => {
    const offset = alignment.char_start_times_ms[index];
    const duration = alignment.char_durations_ms[index];
    if (!Number.isFinite(offset) || !Number.isFinite(duration) || duration <= 0) return [];
    const char = letter.toLowerCase().normalize('NFD')[0] || ' ';
    const open = /[ao]/.test(char) ? 1 : /[eiu]/.test(char) ? .63 : /[bmp\s]/.test(char) ? 0 : .28;
    return [{ start: playback + offset, end: playback + offset + duration, open, round: /[ou]/.test(char) ? .8 : 0 }];
  });
}

// Character timing refines the shape when available. Audio remains the fallback.
export function sphinxMotion(previous: number, volume: number, speaking: boolean, reducedMotion: boolean, cue?: MouthCue, elapsed = 16.7) {
  const energy = speaking && Number.isFinite(volume) ? Math.min(1, Math.max(0, (volume - .015) * 4)) : 0;
  const target = cue && speaking ? energy * (.12 + .88 * cue.open) : energy;
  const rate = 1 - Math.exp(-Math.max(0, elapsed) / (target > previous ? 40 : 72));
  const level = previous + (target - previous) * rate;
  const movement = reducedMotion ? level * .35 : level;
  return {
    level,
    jawY: -.12 * movement,
    mouthScale: .011 + .059 * movement,
    mouthY: -.463 - .055 * movement,
    round: speaking ? (cue?.round || 0) * movement : 0,
  };
}

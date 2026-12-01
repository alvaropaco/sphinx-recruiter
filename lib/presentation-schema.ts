import { z } from 'zod';

export const avatarKey = z.union([z.enum(['sphinx','sentinel']), z.uuid()]);
export const voiceKey = z.union([z.literal('default'), z.uuid()]);
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
export const presentationSchema = z.object({
  name: z.string().trim().min(1).max(150), logo: z.uuid().nullish(),
  accent: color, background: color, welcome: z.string().trim().max(350), closing: z.string().trim().max(350),
  showLogo: z.boolean(), showName: z.boolean(), avatar: avatarKey, voice: voiceKey,
  appearance: z.enum(['natural','subtle','bright']),
});
export type Presentation = z.infer<typeof presentationSchema>;
export const defaultPresentation = (name: string): Presentation => ({
  name, accent: '#d7e1c3', background: '#141614', welcome: 'Bem-vindo à entrevista.',
  closing: 'A equipe de recrutamento recebeu suas respostas.', showLogo: true, showName: true,
  avatar: 'sphinx', voice: 'default', appearance: 'natural',
});

function luminance(hex: string) {
  return [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return sum + weight * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  }, 0);
}
export function contrast(a: string, b: string) {
  const first = luminance(a);
  const second = luminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

export function accessiblePalette({ background,accent }: Pick<Presentation,'background'|'accent'>) {
  const panel = '#' + [1,3,5].map(index => Math.round(parseInt(background.slice(index,index+2),16)*.96+255*.04).toString(16).padStart(2,'0')).join('');
  return contrast(accent,panel)>=4.5 && contrast('#111111',accent)>=4.5 && contrast('#b5b5b5',panel)>=4.5;
}

export const CRITERIA = [
  ['listening', 'Compreensão oral em inglês'],
  ['escalation', 'Decisão de escalonar'],
  ['slack', 'Leitura e escrita em inglês'],
  ['records', 'Atualização de registros'],
  ['ai', 'Uso criterioso de IA'],
] as const;

export const JOB_CRITERIA = [...CRITERIA, ['role_fit', 'Competências da vaga'], ['logic', 'Raciocínio lógico']] as const;
export const STAGES = ['Reunião em inglês', 'Slack em inglês', 'Mudança de cenário'] as const;
export const JOB_STAGES = ['Reunião em inglês', 'Slack em inglês', 'Mudança de cenário', 'Desafio da vaga', 'Enigma de lógica'] as const;
export const JOB_INTRO = 'Olá! Sou a Esfinge do 0xAI Career vetting system. Vamos conversar sobre a vaga e resolver cinco desafios, incluindo um enigma de lógica. Você terá noventa segundos para cada resposta. Quando terminar de responder em voz alta, diga terminei.';
export const INTRO = 'Olá! Sou a Esfinge do 0xAI Career vetting system. Vou apresentar três enigmas sobre o mesmo caso. Você terá noventa segundos para resolver cada um. Quando terminar de responder em voz alta, diga terminei.';
export const TURN_SECONDS = 90;

const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });
export function sentenceCount(value: string) {
  return [...sentences.segment(value)].filter(item => item.segment.trim()).length;
}

export type CandidateState = {
  status: 'pending' | 'active' | 'completed' | 'failed' | 'empty' | 'expired';
  mock: boolean;
  now: number;
  id?: string;
  stage?: number;
  totalStages?: number;
  question?: string;
  messages?: string[];
  deadline?: number;
  processing?: boolean;
  draft?: string;
  revision?: number;
};

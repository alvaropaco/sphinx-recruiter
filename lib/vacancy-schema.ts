import { z } from 'zod';
import { avatarKey, voiceKey } from './presentation-schema';

const criterion = z.object({ id: z.uuid(), label: z.string().trim().min(1).max(150) });
const question = z.object({
  id: z.uuid(), label: z.string().trim().min(1).max(120), prompt: z.string().trim().max(1500),
  source: z.enum(['authored','generated','riddle','followup']),
  mode: z.enum(['oral','written']), seconds: z.number().int().min(30).max(300),
  criteria: z.array(z.uuid()).min(1).max(10), dependsOn: z.uuid().nullish(),
  fallback: z.string().trim().max(1500).nullish(), riddleId: z.number().int().positive().nullish(),
});
export const vacancySchema = z.object({
  title: z.string().trim().min(1).max(150), description: z.string().trim().min(1).max(8000),
  criteria: z.array(criterion).min(1).max(10), questions: z.array(question).min(1).max(10),
  avatar: avatarKey.nullish(), voice: voiceKey.nullish(),
}).superRefine((draft, ctx) => {
  const criteria = new Set(draft.criteria.map(item => item.id));
  const questions = new Set<string>();
  if (criteria.size !== draft.criteria.length) ctx.addIssue({ code: 'custom', path: ['criteria'], message: 'Critérios duplicados.' });
  draft.questions.forEach((item, i) => {
    function invalid(field: string, message: string) {
      ctx.addIssue({ code: 'custom', path: ['questions', i, field], message });
    }
    if (questions.has(item.id)) invalid('id', 'Pergunta duplicada.');
    if (item.criteria.some(id => !criteria.has(id))) invalid('criteria', 'Selecione um critério da vaga.');
    if (item.source === 'followup' && (!item.dependsOn || !questions.has(item.dependsOn) || !item.fallback))
      invalid('dependsOn', 'Selecione uma pergunta anterior compatível e inclua uma alternativa.');
    if ((item.source !== 'riddle' || !item.riddleId) && !item.prompt) invalid('prompt', 'Informe a pergunta.');
    if (item.source === 'riddle' && !item.riddleId) invalid('riddleId', 'Selecione um enigma.');
    questions.add(item.id);
  });
});
export type VacancyDefinition = z.infer<typeof vacancySchema>;
export function starterVacancy(): VacancyDefinition {
  const criterion = crypto.randomUUID();
  const make = (label: string, prompt: string, mode: 'oral' | 'written' = 'oral') => ({
    id: crypto.randomUUID(), label, prompt, mode, criteria: [criterion], source: 'authored' as const, seconds: 90,
  });
  const opening = make('Reunião em inglês', 'Describe in English how you would verify an urgent issue and update the person responsible.');
  return { title: '', description: '', criteria: [{ id: criterion, label: 'Raciocínio e competências da vaga' }], questions: [
    opening, make('Slack em inglês', 'Escreva em inglês uma atualização breve para a equipe.', 'written'),
    { ...make('Mudança de cenário','Como sua decisão mudaria se o prazo fosse reduzido pela metade?'), source: 'followup', dependsOn: opening.id, fallback: 'Como você priorizaria uma tarefa urgente se o prazo fosse reduzido pela metade?' },
    make('Desafio da vaga','Descreva como priorizaria duas responsabilidades da vaga que exigem atenção ao mesmo tempo.'),
    { ...make('Enigma de lógica',''), source: 'riddle', riddleId: 1 },
  ] };
}

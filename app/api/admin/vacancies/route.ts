import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { configuration } from '../../../../lib/config';
import { withCompany } from '../../../../lib/db';
import { draftProfessionalQuestion } from '../../../../lib/job-providers';
import { presentationChoices } from '../../../../lib/presentation';
import { principal } from '../../../../lib/recruiting-auth';
import { bodyJson, checkOrigin, failure, HttpError, json } from '../../../../lib/security';
import { closeVacancy, listVacancies, previewVacancy, saveVacancy, vacancyInvite } from '../../../../lib/vacancies';
import { starterVacancy, vacancySchema } from '../../../../lib/vacancy-schema';
import { riddles } from '../../../../lib/riddles';

const requestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), id: z.uuid().optional(), version: z.number().int().positive().optional(), draft: z.unknown(), publish: z.boolean() }),
  z.object({ action: z.literal('preview'), draft: z.unknown() }),
  z.object({ action: z.literal('generate'), description: z.string().trim().min(1).max(8000), criterion: z.string().trim().min(1).max(150), mode: z.enum(['oral','written']) }),
  z.object({ action: z.literal('close'), id: z.uuid() }),
  z.object({ action: z.literal('invite'), id: z.uuid(), hours: z.number().int().min(1).max(8760).nullable().optional() }),
]);

function issues(error: z.ZodError) {
  return json({ error: 'dados_invalidos', fields: error.issues.map(issue => ({ path: issue.path.join('.'), message: issue.message })) }, 422);
}

export async function GET(request: NextRequest) {
  try {
    if (!configuration().configurable) throw new HttpError(404, 'rota');
    const member = await principal(request);
    return await withCompany(member.company.id, async () => json({ vacancies: await listVacancies(), starter: starterVacancy(),
      choices: await presentationChoices(), riddles: riddles.map(({ id, question }) => ({ id, question })) }));
  } catch (error) { return failure(error); }
}

export async function POST(request: NextRequest) {
  try {
    checkOrigin(request);
    if (!configuration().configurable) throw new HttpError(404, 'rota');
    const member = await principal(request);
    const parsed = requestSchema.safeParse(await bodyJson(request, 96_000));
    if (!parsed.success) return issues(parsed.error);
    const data = parsed.data;
    return await withCompany(member.company.id, async () => {
      if (data.action === 'generate') return json(await draftProfessionalQuestion(data.description, data.criterion, data.mode));
      if (data.action === 'invite') return json(await vacancyInvite(data.id, data.hours));
      if (data.action === 'close') {
        await closeVacancy(data.id);
        return json({ ok: true });
      }
      const draft = vacancySchema.safeParse(data.draft);
      if (!draft.success) return issues(draft.error);
      if (data.action === 'preview') return json(await previewVacancy(draft.data));
      return json(await saveVacancy(data.id, data.version, draft.data, data.publish));
    });
  } catch (error) { return failure(error); }
}

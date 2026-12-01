import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { imageMime } from '../../../../scripts/presenter-assets.mjs';
import { configuration } from '../../../../lib/config';
import { db, withCompany } from '../../../../lib/db';
import { presentation, presentationChoices, publicPresentation, savePresentation, validatePresenter } from '../../../../lib/presentation';
import { accessiblePalette, presentationSchema, voiceKey } from '../../../../lib/presentation-schema';
import { principal } from '../../../../lib/recruiting-auth';
import { bodyJson, checkOrigin, failure, HttpError, json, limitedBody, privateHeaders } from '../../../../lib/security';
import { voiceSample } from '../../../../lib/voice-provider';

export async function GET(request: NextRequest) {
  try {
    if (!configuration().configurable) throw new HttpError(404, 'rota');
    const owner = (await principal(request, true)).company.id;
    return await withCompany(owner, async () => {
      const company = await presentation();
      return json({ version: company.presentation_version, draft: company.presentation_draft ?? company.published,
        published: await publicPresentation(company.published), choices: await presentationChoices() });
    });
  } catch (error) { return failure(error); }
}

const inputSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), version: z.number().int().min(0), config: presentationSchema, publish: z.boolean() }),
  z.object({ action: z.literal('preview'), config: presentationSchema }),
  z.object({ action: z.literal('voice'), voice: voiceKey }),
]);
export async function POST(request: NextRequest) {
  try {
    checkOrigin(request);
    if (!configuration().configurable) throw new HttpError(404, 'rota');
    const owner = (await principal(request, true)).company.id;
    return await withCompany(owner, async () => {
      if (request.headers.get('content-type') === 'application/octet-stream') {
        const bytes = await limitedBody(request, 2 * 1024 * 1024);
        let mime: string;
        try { mime = imageMime(bytes); } catch { throw new HttpError(422, 'imagem_invalida'); }
        const { rows: [asset] } = await db().query('INSERT INTO presenter_assets(mime,bytes) VALUES ($1,$2) RETURNING id',[mime,bytes]);
        return json(asset, 201);
      }
      const parsed = inputSchema.safeParse(await bodyJson(request));
      if (!parsed.success) return json({ error: 'dados_invalidos', fields: parsed.error.issues.map(i => ({ path:i.path.join('.'),message:i.message })) }, 422);
      const data = parsed.data;
      if (data.action === 'voice') {
        await validatePresenter(null,data.voice);
        const sample = await voiceSample(data.voice);
        return new NextResponse(new Uint8Array(sample), { headers: { ...privateHeaders, 'Content-Type': 'audio/mpeg' } });
      }
      if (data.action === 'preview') {
        if (!accessiblePalette(data.config)) throw new HttpError(422,'contraste');
        await validatePresenter(data.config.avatar,data.config.voice);
        const sanitized = { ...data.config, logo: data.config.logo &&
          (await db().query("SELECT 1 FROM presenter_assets WHERE company_id=sphinx_company() AND id=$1 AND mime LIKE 'image/%'",[data.config.logo])).rowCount ? data.config.logo : null };
        return json({ room: await publicPresentation(sanitized) });
      }
      return json(await savePresentation(data.config,data.version,data.publish));
    });
  } catch (error) { return failure(error); }
}

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { inviteCompany, transaction, withCompany } from '../../../../../lib/db';
import { readPresentationAsset, validAssetGrant } from '../../../../../lib/presentation';
import { principal } from '../../../../../lib/recruiting-auth';
import { BROWSER_COOKIE, failure, HttpError, privateHeaders } from '../../../../../lib/security';

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const id = z.uuid().safeParse((await context.params).id);
    if (!id.success) throw new HttpError(404, 'arquivo_indisponivel');
    const { searchParams } = request.nextUrl;
    const grant = searchParams.get('grant');
    let owner: string | null;
    if (grant) {
      const digest = searchParams.get('invite') || '';
      const browser = request.cookies.get(BROWSER_COOKIE)?.value;
      if (!browser || !validAssetGrant(id.data, digest, browser, Number(searchParams.get('expiry')), grant))
        throw new HttpError(404, 'arquivo_indisponivel');
      owner = await inviteCompany(digest);
    } else {
      owner = (await principal(request)).company.id;
    }
    if (!owner) throw new HttpError(404, 'arquivo_indisponivel');
    const asset = await withCompany(owner, () => transaction(client => readPresentationAsset(client, id.data)));
    if (!asset) throw new HttpError(404, 'arquivo_indisponivel');
    return new NextResponse(new Uint8Array(asset.bytes), { headers: { ...privateHeaders, 'Content-Type': asset.mime,
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' } });
  } catch (error) { return failure(error); }
}

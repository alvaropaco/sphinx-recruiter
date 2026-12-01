import { createHash, createHmac, createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { configuration } from './config';

export const token = () => randomBytes(32).toString('base64url');
export const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
export const ADMIN_COOKIE = 'sphinx_admin';
export const BROWSER_COOKIE = 'sphinx_browser';

export function cookie(maxAge: number) {
  return { httpOnly: true, sameSite: 'strict' as const, secure: configuration().secure, path: '/', maxAge };
}

export function equivalent(a: string, b: string) {
  return timingSafeEqual(Buffer.from(hash(a), 'hex'), Buffer.from(hash(b), 'hex'));
}

const adminSignature = (value: string) =>
  createHmac('sha256', configuration().sessionSecret).update('admin-v1:' + value).digest('base64url');

export function makeAdminSession() {
  const body = String(Date.now() + 8 * 3600_000) + '.' + token();
  return body + '.' + adminSignature(body);
}

export function isAdmin(request: NextRequest) {
  const value = request.cookies.get(ADMIN_COOKIE)?.value || '';
  const [expiry, nonce, signature, extra] = value.split('.');
  return !extra && /^\d{13}$/.test(expiry || '') && Number(expiry) > Date.now() &&
    tokenPattern.test(nonce || '') && typeof signature === 'string' &&
    equivalent(signature, adminSignature(expiry + '.' + nonce));
}

function inviteKey() {
  return createHash('sha256').update('invite-v1:' + configuration().sessionSecret).digest();
}

export function seal(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', inviteKey(), iv);
  const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

export function unseal(value: string) {
  const data = Buffer.from(value, 'base64url');
  const cipher = createDecipheriv('aes-256-gcm', inviteKey(), data.subarray(0, 12));
  cipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString('utf8');
}

export const privateHeaders = { 'Cache-Control': 'no-store, private' };

export function json(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: privateHeaders });
}
export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}
export function checkOrigin(request: NextRequest) {
  if (request.headers.get('origin') !== configuration().origin) throw new HttpError(403, 'origem');
}

export async function limitedBody(request: NextRequest, limit: number) {
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, 'dados_invalidos');
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, length);
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel();
        throw new HttpError(413, 'dados_grandes');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

export async function bodyJson(request: NextRequest, limit = 24_000) {
  try {
    return JSON.parse((await limitedBody(request, limit)).toString('utf8'));
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'dados_invalidos');
  }
}

export function failure(error: unknown) {
  if (error instanceof HttpError) return json({ error: error.code }, error.status);
  console.error('falha_interna_api');
  return json({ error: 'falha_interna' }, 500);
}

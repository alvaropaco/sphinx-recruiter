import { z } from 'zod';
import { configuration } from './config';
import { db } from './db';
import { synthesize } from './providers';
import { HttpError } from './security';

export type VoiceBinding = { agent_id?: string; voice_id?: string; version_id?: string };
export async function voiceBinding(key: string, client = db()): Promise<VoiceBinding> {
  if (key === 'default') return {
    agent_id: process.env.CONFIGURABLE_DEFAULT_AGENT_ID,
    version_id: process.env.CONFIGURABLE_DEFAULT_AGENT_VERSION,
    voice_id: process.env.CONFIGURABLE_DEFAULT_VOICE_ID,
  };
  const { rows: [row] } = await client.query<{ agent_id: string; version_id: string; voice_id: string }>(
    'SELECT agent_id,version_id,voice_id FROM company_voices WHERE company_id=sphinx_company() AND id=$1', [key]);
  if (!row) throw new HttpError(503, 'servico_voz_indisponivel');
  return row;
}

export async function voiceSample(key: string, script = 'Olá. Esta é a voz da sua entrevista.', pinned?: VoiceBinding) {
  const binding = pinned ?? await voiceBinding(key);
  if (!configuration().mock && !binding.voice_id) throw new HttpError(503, 'servico_voz_indisponivel');
  return synthesize(script, undefined, false, binding.voice_id);
}

export async function voiceGrant(key: string, trackDeletion: boolean, pinned?: VoiceBinding) {
  const binding = pinned ?? await voiceBinding(key);
  if (configuration().mock) return { mock: true, signedUrl: null, providerId: trackDeletion ? 'conv_mock_' + crypto.randomUUID() : null,
    providerRevision: 'mock:' + key, voice: key };
  if (!binding.agent_id || !binding.version_id) throw new HttpError(503, 'servico_voz_indisponivel');
  const params = new URLSearchParams({ agent_id: binding.agent_id, version_id: binding.version_id });
  if (trackDeletion) params.set('include_conversation_id', 'true');
  try {
    const response = await fetch('https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?' + params,
      { headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY! }, cache: 'no-store', signal: AbortSignal.timeout(12_000) });
    if (!response.ok) throw new Error();
    const data = z.object({ signed_url: z.url(), conversation_id: z.string().optional() }).parse(await response.json());
    const url = new URL(data.signed_url);
    const providerId = trackDeletion ? data.conversation_id || url.searchParams.get('conversation_id') : null;
    if (url.protocol !== 'wss:' || !url.hostname.endsWith('.elevenlabs.io') ||
      (trackDeletion && !/^conv_[a-z0-9_-]{8,120}$/i.test(providerId || ''))) throw new Error();
    return { mock: false, signedUrl: data.signed_url, providerId, providerRevision: binding.version_id };
  } catch {
    throw new HttpError(503, 'servico_voz_indisponivel');
  }
}

export async function deleteProviderConversation(id: string) {
  if (configuration().mock) return;
  const response = await fetch('https://api.elevenlabs.io/v1/convai/conversations/' + encodeURIComponent(id), {
    method: 'DELETE', headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY! }, signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok && response.status !== 404) throw new Error('provider_delete');
}

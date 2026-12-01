export function configuration() {
  const mock = process.env.PROVIDER_MODE === 'mock';
  const base = process.env.APP_URL || 'http://localhost:3000';
  const url = new URL(base);
  const sessionSecret = process.env.SESSION_SECRET || '';
  const password = process.env.ADMIN_PASSWORD || '';
  if (sessionSecret.length < 32 || (mock && process.env.ENABLE_LEGACY_TEST_LOGIN === 'true' && password.length < 16)) throw new Error('Credenciais administrativas inválidas');
  if (process.env.PROVIDER_MODE !== 'live' && !mock) throw new Error('PROVIDER_MODE inválido');
  if (!mock && (url.protocol !== 'https:' || !process.env.OPENAI_API_KEY ||
    !process.env.ELEVENLABS_API_KEY || !process.env.ELEVENLABS_VOICE_ID)) {
    throw new Error('HTTPS e credenciais dos provedores são necessários');
  }
  if (mock && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error('Modo simulado disponível somente em loopback');
  }
  return {
    mock, configurable: process.env.ENABLE_CONFIGURABLE_INTERVIEWS === 'true', origin: url.origin, secure: url.protocol === 'https:', sessionSecret, password,
    questionModel: process.env.OPENAI_QUESTION_MODEL || 'gpt-4o-mini',
    evaluationModel: process.env.OPENAI_EVALUATION_MODEL || 'gpt-4o-mini',
    voice: process.env.ELEVENLABS_VOICE_ID || '',
    meetingVoice: process.env.ELEVENLABS_MEETING_VOICE_ID || process.env.ELEVENLABS_VOICE_ID || '',
    ttsModel: process.env.ELEVENLABS_TTS_MODEL || 'eleven_multilingual_v2',
    sttModel: process.env.ELEVENLABS_STT_MODEL || 'scribe_v3',
  };
}

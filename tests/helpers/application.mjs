import { cp, mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

export async function startApplication(url, env = {}) {
  const child = spawn(process.execPath, ['.next/standalone/server.js'], {
    env: { ...process.env, HOSTNAME: url.hostname, PORT: url.port, NEXT_TELEMETRY_DISABLED: '1', ...env },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  try {
    for (let retry = 0; retry < 60; retry++) {
      if (child.exitCode !== null) throw new Error('Servidor terminou durante a inicialização.');
      try {
        if ((await fetch(url.origin + '/api/health')).ok) return child;
      } catch {}
      await delay(200);
    }
    throw new Error('Health check demorou para responder.');
  } catch (error) {
    await stopApplication(child);
    throw error;
  }
}

export async function stopApplication(child) {
  if (child.exitCode === null && child.signalCode === null) {
    const ended = once(child, 'exit');
    child.kill();
    await ended;
  }
}

export async function prepareApplication() {
  await mkdir('.next/standalone/.next', { recursive: true });
  await Promise.all([
    cp('.next/static', '.next/standalone/.next/static', { recursive: true }),
    cp('public', '.next/standalone/public', { recursive: true }),
    cp('fixtures', '.next/standalone/fixtures', { recursive: true }),
  ]);
}

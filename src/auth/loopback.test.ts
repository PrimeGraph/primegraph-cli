import { describe, expect, it } from 'vitest';

import { startLoopback } from './loopback';
import { CliError } from '../output/errors';

async function visit(url: string): Promise<{ status: number; type: string | null }> {
  const response = await fetch(url);
  await response.text();
  return { status: response.status, type: response.headers.get('content-type') };
}

describe('startLoopback', () => {
  it('listens on 127.0.0.1 on a free port with a /callback redirect', async () => {
    const loopback = await startLoopback({ state: 's' });

    try {
      expect(loopback.redirectUri).toMatch(/^http:\/\/127\.0\.0\.1:[1-9]\d*\/callback$/u);
    } finally {
      loopback.close();
    }
  });

  it('resolves the code for a matching state, answers a page and closes', async () => {
    const loopback = await startLoopback({ state: 'state-1' });

    const page = await visit(`${loopback.redirectUri}?code=code-1&state=state-1`);

    expect(page.status).toBe(200);
    expect(page.type).toMatch(/text\/html/u);
    await expect(loopback.code).resolves.toBe('code-1');
    await expect(fetch(loopback.redirectUri)).rejects.toThrow();
  });

  it('rejects a callback with a wrong state', async () => {
    const loopback = await startLoopback({ state: 'state-1' });
    const code = loopback.code.catch((err: unknown) => err);

    const page = await visit(`${loopback.redirectUri}?code=code-1&state=other`);

    expect(page.status).toBe(400);
    const err = await code;
    expect(err).toBeInstanceOf(CliError);
    expect(String(err)).toMatch(/state/u);
  });

  it('rejects a refused authorization', async () => {
    const loopback = await startLoopback({ state: 'state-1' });
    const code = loopback.code.catch((err: unknown) => err);

    await visit(`${loopback.redirectUri}?error=access_denied&state=state-1`);

    const err = await code;
    expect(err).toBeInstanceOf(CliError);
    expect(String(err)).toMatch(/access_denied/u);
  });

  it('ignores other paths and keeps waiting', async () => {
    const loopback = await startLoopback({ state: 'state-1' });
    const origin = new URL(loopback.redirectUri).origin;

    expect((await visit(`${origin}/favicon.ico`)).status).toBe(404);
    await visit(`${loopback.redirectUri}?code=code-2&state=state-1`);
    await expect(loopback.code).resolves.toBe('code-2');
  });

  it('gives up after the timeout', async () => {
    const loopback = await startLoopback({ state: 'state-1', timeoutMs: 20 });

    await expect(loopback.code).rejects.toThrow(/timed out/u);
    await expect(fetch(loopback.redirectUri)).rejects.toThrow();
  });
});

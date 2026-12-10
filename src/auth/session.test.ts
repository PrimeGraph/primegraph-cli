import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { accessTokenFor } from './session';
import { type Credentials, loadCredentials, saveCredentials } from './token-store';
import { CliError, NotSignedInError } from '../output/errors';

const HOST = 'http://localhost:8080';
const NOW = 1_700_000_000_000;

const metadata = {
  authorization_endpoint: 'http://localhost:4200/login',
  token_endpoint: 'http://localhost:8080/token',
  registration_endpoint: 'http://localhost:8080/register',
};

const stored: Credentials = {
  clientId: 'client-1',
  refreshToken: 'refresh-1',
  accessToken: 'access-1',
  expiresAt: NOW + 120_000,
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

function fakeServer(token: () => Response): typeof fetch {
  return vi.fn<typeof fetch>((input) => {
    const url = String(input);
    if (url.endsWith('/.well-known/oauth-authorization-server')) {
      return Promise.resolve(json(200, metadata));
    }
    if (url === metadata.token_endpoint) {
      return Promise.resolve(token());
    }
    return Promise.reject(new Error(`unexpected ${url}`));
  });
}

describe('accessTokenFor', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'primegraph cli é-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('throws NotSignedInError without credentials', async () => {
    const fetch = fakeServer(() => json(500, {}));

    await expect(accessTokenFor(HOST, { fetch, now: () => NOW, dir })).rejects.toThrow(
      NotSignedInError,
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it('returns the stored token while it has more than a minute left', async () => {
    await saveCredentials({ host: HOST, credentials: stored, dir });
    const fetch = fakeServer(() => json(500, {}));

    expect(await accessTokenFor(HOST, { fetch, now: () => NOW, dir })).toBe('access-1');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('refreshes a token about to expire and stores the rotated pair', async () => {
    await saveCredentials({ host: HOST, credentials: { ...stored, expiresAt: NOW + 59_000 }, dir });
    const fetch = fakeServer(() =>
      json(200, { access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 3600 }),
    );

    expect(await accessTokenFor(HOST, { fetch, now: () => NOW, dir })).toBe('access-2');
    expect(await loadCredentials(HOST, dir)).toEqual({
      clientId: 'client-1',
      refreshToken: 'refresh-2',
      accessToken: 'access-2',
      expiresAt: NOW + 3_600_000,
    });
  });

  it('on a refused refresh removes the credentials and asks to sign in again', async () => {
    await saveCredentials({ host: HOST, credentials: { ...stored, expiresAt: NOW }, dir });
    const fetch = fakeServer(() =>
      json(400, { error: 'invalid_grant', error_description: 'TOKEN_EXPIRED' }),
    );

    const err = await accessTokenFor(HOST, { fetch, now: () => NOW, dir }).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(NotSignedInError);
    expect(String(err)).toMatch(/primegraph auth sign-in/u);
    expect(await loadCredentials(HOST, dir)).toBeNull();
  });

  it('on a server failure keeps the credentials', async () => {
    await saveCredentials({ host: HOST, credentials: { ...stored, expiresAt: NOW }, dir });
    const fetch = fakeServer(() => json(503, {}));

    const err = await accessTokenFor(HOST, { fetch, now: () => NOW, dir }).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(CliError);
    expect(err).not.toBeInstanceOf(NotSignedInError);
    expect(await loadCredentials(HOST, dir)).toEqual({ ...stored, expiresAt: NOW });
  });

  it('on a network failure keeps the credentials', async () => {
    await saveCredentials({ host: HOST, credentials: { ...stored, expiresAt: NOW }, dir });
    const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(new TypeError('offline'));

    await expect(accessTokenFor(HOST, { fetch, now: () => NOW, dir })).rejects.toThrow(/offline/u);
    expect(await loadCredentials(HOST, dir)).not.toBeNull();
  });
});

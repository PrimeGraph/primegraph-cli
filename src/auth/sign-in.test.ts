import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { codeChallengeOf } from './pkce';
import { signIn } from './sign-in';
import { loadCredentials } from './token-store';

const HOST = 'http://localhost:8080';
const NOW = 1_700_000_000_000;

const metadata = {
  authorization_endpoint: 'http://localhost:4200/login',
  token_endpoint: 'http://localhost:8080/token',
  registration_endpoint: 'http://localhost:8080/register',
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

function fakeServer(): ReturnType<typeof vi.fn<typeof fetch>> {
  return vi.fn<typeof fetch>((input) => {
    const url = String(input);
    if (url === `${HOST}/.well-known/oauth-authorization-server`) {
      return Promise.resolve(json(200, metadata));
    }
    if (url === metadata.registration_endpoint) {
      return Promise.resolve(json(201, { client_id: 'client-1' }));
    }
    if (url === metadata.token_endpoint) {
      return Promise.resolve(
        json(200, { access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 3600 }),
      );
    }
    return Promise.reject(new Error(`unexpected ${url}`));
  });
}

/** Plays the browser: follows the authorization page straight back to the loopback. */
async function approve(authorizationUrl: string): Promise<void> {
  const params = new URL(authorizationUrl).searchParams;
  const callback = new URL(params.get('redirect_uri') ?? '');
  callback.searchParams.set('code', 'code-1');
  callback.searchParams.set('state', params.get('state') ?? '');
  await (await fetch(callback)).text();
}

describe('signIn', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'primegraph cli é-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('walks discovery, registration, the authorization page and the token exchange', async () => {
    const fetchFn = fakeServer();
    const lines: string[] = [];
    let opened = '';

    const credentials = await signIn({
      host: HOST,
      openBrowser: async (url) => {
        opened = url;
        await approve(url);
      },
      print: (line) => lines.push(line),
      fetch: fetchFn,
      now: () => NOW,
      dir,
    });

    const url = new URL(opened);
    expect(`${url.origin}${url.pathname}`).toBe(metadata.authorization_endpoint);
    const params = url.searchParams;
    const redirectUri = params.get('redirect_uri') ?? '';
    expect(params.get('client_id')).toBe('client-1');
    expect(redirectUri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/u);
    expect(params.get('state')).toMatch(/^[A-Za-z0-9_-]{22,}$/u);
    expect(params.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(params.get('code_challenge_method')).toBe('S256');
    expect(params.get('response_type')).toBe('code');
    expect(lines.some((line) => line.includes(opened))).toBe(true);

    const registration = fetchFn.mock.calls.find(
      ([input]) => String(input) === metadata.registration_endpoint,
    );
    expect(JSON.parse(String(registration?.[1]?.body)).redirect_uris).toEqual([redirectUri]);

    const exchange = fetchFn.mock.calls.find(
      ([input]) => String(input) === metadata.token_endpoint,
    );
    const form = new URLSearchParams(String(exchange?.[1]?.body));
    expect(form.get('code')).toBe('code-1');
    expect(form.get('redirect_uri')).toBe(redirectUri);
    expect(codeChallengeOf(form.get('code_verifier') ?? '')).toBe(params.get('code_challenge'));

    const expected = {
      clientId: 'client-1',
      refreshToken: 'refresh-1',
      accessToken: 'access-1',
      expiresAt: NOW + 3_600_000,
    };
    expect(credentials).toEqual(expected);
    expect(await loadCredentials(HOST, dir)).toEqual(expected);
  });

  it('without a browser only prints the URL', async () => {
    const lines: string[] = [];
    const approved: Promise<void>[] = [];

    await signIn({
      host: HOST,
      openBrowser: null,
      print: (line) => {
        lines.push(line);
        const url = /https?:\/\/\S+login\S*/u.exec(line)?.[0];
        if (url) {
          approved.push(approve(url));
        }
      },
      fetch: fakeServer(),
      now: () => NOW,
      dir,
    });

    await Promise.all(approved);
    expect(approved).toHaveLength(1);
    expect(await loadCredentials(HOST, dir)).not.toBeNull();
  });

  it('still waits for the callback when the browser cannot be opened', async () => {
    const lines: string[] = [];

    await signIn({
      host: HOST,
      openBrowser: () => Promise.reject(new Error('no display')),
      print: (line) => {
        lines.push(line);
        const url = /https?:\/\/\S+login\S*/u.exec(line)?.[0];
        if (url) {
          void approve(url);
        }
      },
      fetch: fakeServer(),
      now: () => NOW,
      dir,
    });

    expect(lines.some((line) => line.includes('no display'))).toBe(true);
    expect(await loadCredentials(HOST, dir)).not.toBeNull();
  });
});

import { describe, expect, it, vi } from 'vitest';

import { CliError } from '../output/errors';
import { exchangeCode, refreshTokens, TokenRefusedError } from './token-endpoint';

const TOKEN = 'http://localhost:8080/token';

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

const issued = { access_token: 'a', token_type: 'Bearer', expires_in: 3600, refresh_token: 'r' };

describe('token endpoint', () => {
  it('exchanges an authorization code with its verifier as a form', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(answer(200, issued));

    const tokens = await exchangeCode({
      tokenEndpoint: TOKEN,
      clientId: 'client-1',
      code: 'code-1',
      codeVerifier: 'verifier-1',
      redirectUri: 'http://127.0.0.1:5000/callback',
      fetch,
    });

    expect(tokens).toEqual({ accessToken: 'a', refreshToken: 'r', expiresIn: 3600 });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe(TOKEN);
    expect(init?.method).toBe('POST');
    expect(Object.fromEntries(new URLSearchParams(String(init?.body)))).toEqual({
      grant_type: 'authorization_code',
      code: 'code-1',
      code_verifier: 'verifier-1',
      redirect_uri: 'http://127.0.0.1:5000/callback',
      client_id: 'client-1',
    });
  });

  it('refreshes with a refresh token', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(answer(200, issued));

    await refreshTokens({ tokenEndpoint: TOKEN, clientId: 'c', refreshToken: 'old', fetch });

    const body = new URLSearchParams(String(fetch.mock.calls[0]?.[1]?.body));
    expect(body.get('grant_type')).toBe('refresh_token');
    expect(body.get('refresh_token')).toBe('old');
  });

  it('reports a refused grant as TokenRefusedError with the server description', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(
        answer(400, { error: 'invalid_grant', error_description: 'TOKEN_EXPIRED' }),
      );

    const err = await refreshTokens({
      tokenEndpoint: TOKEN,
      clientId: 'c',
      refreshToken: 'old',
      fetch,
    }).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(TokenRefusedError);
    expect(String(err)).toMatch(/TOKEN_EXPIRED/u);
  });

  it('reports a server failure as a plain CliError', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(answer(500, { error: 'server_error' }));

    const err = await refreshTokens({
      tokenEndpoint: TOKEN,
      clientId: 'c',
      refreshToken: 'old',
      fetch,
    }).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(CliError);
    expect(err).not.toBeInstanceOf(TokenRefusedError);
  });

  it('refuses a success without tokens', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(answer(200, {}));

    await expect(
      refreshTokens({ tokenEndpoint: TOKEN, clientId: 'c', refreshToken: 'old', fetch }),
    ).rejects.toThrow(CliError);
  });
});

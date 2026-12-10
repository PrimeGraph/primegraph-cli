import { describe, expect, it, vi } from 'vitest';

import { discoverAuthServer, registerClient } from './discovery';

const metadata = {
  issuer: 'http://localhost:8080',
  authorization_endpoint: 'http://localhost:4200/login',
  token_endpoint: 'http://localhost:8080/token',
  registration_endpoint: 'http://localhost:8080/register',
};

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('discoverAuthServer', () => {
  it('reads the endpoints from the authorization server metadata of the host', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(answer(200, metadata));

    expect(await discoverAuthServer('http://localhost:8080', fetch)).toEqual({
      authorizationEndpoint: 'http://localhost:4200/login',
      tokenEndpoint: 'http://localhost:8080/token',
      registrationEndpoint: 'http://localhost:8080/register',
    });
    expect(fetch.mock.calls[0]?.[0]).toBe(
      'http://localhost:8080/.well-known/oauth-authorization-server',
    );
  });

  it('refuses metadata without an endpoint', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(answer(200, { ...metadata, token_endpoint: undefined }));

    await expect(discoverAuthServer('http://localhost:8080', fetch)).rejects.toThrow(
      /token_endpoint/u,
    );
  });

  it('names the host it could not reach', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(new TypeError('offline'));

    await expect(discoverAuthServer('http://localhost:8080', fetch)).rejects.toThrow(
      /localhost:8080.*offline/u,
    );
  });
});

describe('registerClient', () => {
  it('registers a public client for the loopback redirect and returns its id', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(answer(201, { client_id: 'client-1' }));

    const clientId = await registerClient({
      registrationEndpoint: 'http://localhost:8080/register',
      redirectUri: 'http://127.0.0.1:5000/callback',
      fetch,
    });

    expect(clientId).toBe('client-1');
    const init = fetch.mock.calls[0]?.[1];
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toMatchObject({
      redirect_uris: ['http://127.0.0.1:5000/callback'],
      token_endpoint_auth_method: 'none',
    });
  });

  it('fails when the server answers no client id', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(answer(500, {}));

    await expect(
      registerClient({ registrationEndpoint: 'http://x/register', redirectUri: 'r', fetch }),
    ).rejects.toThrow(/register/u);
  });
});

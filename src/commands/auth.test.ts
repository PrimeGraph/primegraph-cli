import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import yargs from 'yargs';

import { type Credentials, loadCredentials, saveCredentials } from '../auth/token-store';
import { NotSignedInError } from '../output/errors';
import { type AuthCommandDeps, authCommand } from './auth';

const HOST = 'http://localhost:8080';

const credentials: Credentials = {
  clientId: 'client-1',
  refreshToken: 'refresh-1',
  accessToken: 'access-1',
  expiresAt: Number.MAX_SAFE_INTEGER,
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

async function run(deps: AuthCommandDeps, argv: string[]): Promise<void> {
  await yargs(argv)
    .command(authCommand(deps))
    .strict()
    .exitProcess(false)
    .fail((message: string | null, err: Error | undefined) => {
      throw err ?? new Error(message ?? 'failed');
    })
    .parseAsync();
}

describe('auth command', () => {
  let dir: string;
  let lines: string[];
  let deps: AuthCommandDeps;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'primegraph cli é-'));
    lines = [];
    deps = {
      call: vi.fn().mockResolvedValue({ email: 'ada@example.com' }),
      print: (text) => lines.push(text),
      host: HOST,
      format: 'json',
      dir,
    };
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('sign-out removes the session and says so', async () => {
    await saveCredentials({ host: HOST, credentials, dir });

    await run(deps, ['auth', 'sign-out']);

    expect(lines).toEqual([`Signed out of ${HOST}`]);
    expect(await loadCredentials(HOST, dir)).toBeNull();
  });

  it('sign-out reports when there was no session', async () => {
    await run(deps, ['auth', 'sign-out']);

    expect(lines).toEqual([`There was no session on ${HOST}`]);
  });

  it('status names the host and the profile of the signed-in user', async () => {
    await saveCredentials({ host: HOST, credentials, dir });

    await run(deps, ['auth', 'status']);

    expect(deps.call).toHaveBeenCalledWith('get_profile', {});
    expect(JSON.parse(lines.join('\n'))).toEqual({
      host: HOST,
      signedIn: true,
      profile: { email: 'ada@example.com' },
    });
  });

  it('status without a session calls nothing', async () => {
    await run(deps, ['auth', 'status']);

    expect(deps.call).not.toHaveBeenCalled();
    expect(JSON.parse(lines.join('\n'))).toEqual({ host: HOST, signedIn: false });
  });

  it('status after the server ended the session reports signed out', async () => {
    await saveCredentials({ host: HOST, credentials, dir });
    deps.call = vi.fn().mockRejectedValue(new NotSignedInError());

    await run(deps, ['auth', 'status']);

    expect(JSON.parse(lines.join('\n'))).toEqual({ host: HOST, signedIn: false });
  });

  it('sign-in --no-browser prints the address and never opens a browser', async () => {
    const openBrowser = vi.fn<(url: string) => Promise<void>>();
    const visits: Promise<unknown>[] = [];
    deps.openBrowser = openBrowser;
    deps.print = (text) => {
      lines.push(text);
      const url = /http:\/\/localhost:4200\/login\S*/u.exec(text)?.[0];
      if (url) {
        const params = new URL(url).searchParams;
        const callback = new URL(params.get('redirect_uri') ?? '');
        callback.searchParams.set('code', 'code-1');
        callback.searchParams.set('state', params.get('state') ?? '');
        visits.push(fetch(callback).then((response) => response.text()));
      }
    };
    deps.fetch = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.endsWith('/.well-known/oauth-authorization-server')) {
        return Promise.resolve(
          json(200, {
            authorization_endpoint: 'http://localhost:4200/login',
            token_endpoint: `${HOST}/token`,
            registration_endpoint: `${HOST}/register`,
          }),
        );
      }
      if (url.endsWith('/register')) {
        return Promise.resolve(json(201, { client_id: 'client-1' }));
      }
      return Promise.resolve(
        json(200, { access_token: 'a', refresh_token: 'r', expires_in: 3600 }),
      );
    });

    await run(deps, ['auth', 'sign-in', '--no-browser']);
    await Promise.all(visits);

    expect(openBrowser).not.toHaveBeenCalled();
    expect(visits).toHaveLength(1);
    expect(lines.at(-1)).toBe(`Signed in to ${HOST}`);
    expect((await loadCredentials(HOST, dir))?.accessToken).toBe('a');
  });
});

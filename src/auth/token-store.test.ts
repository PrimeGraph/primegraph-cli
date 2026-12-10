import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  clearCredentials,
  type Credentials,
  loadCredentials,
  saveCredentials,
} from './token-store';

const credentials: Credentials = {
  clientId: 'client-1',
  refreshToken: 'refresh-1',
  accessToken: 'access-1',
  expiresAt: 1_000,
};

describe('token store', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'primegraph cli é-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('has no credentials before a sign-in', async () => {
    expect(await loadCredentials('http://a', dir)).toBeNull();
  });

  it('keeps credentials per host', async () => {
    await saveCredentials({ host: 'http://a', credentials, dir });
    await saveCredentials({
      host: 'http://b',
      credentials: { ...credentials, accessToken: 'access-b' },
      dir,
    });

    expect(await loadCredentials('http://a', dir)).toEqual(credentials);
    expect((await loadCredentials('http://b', dir))?.accessToken).toBe('access-b');
  });

  it('clears one host and reports whether there was a session', async () => {
    await saveCredentials({ host: 'http://a', credentials, dir });
    await saveCredentials({ host: 'http://b', credentials, dir });

    expect(await clearCredentials('http://a', dir)).toBe(true);
    expect(await clearCredentials('http://a', dir)).toBe(false);
    expect(await loadCredentials('http://a', dir)).toBeNull();
    expect(await loadCredentials('http://b', dir)).toEqual(credentials);
  });

  it('treats a malformed entry as absent', async () => {
    await writeFile(
      join(dir, 'credentials.json'),
      JSON.stringify({ hosts: { 'http://a': { clientId: 'c', expiresAt: 'soon' } } }),
    );

    expect(await loadCredentials('http://a', dir)).toBeNull();
  });
});

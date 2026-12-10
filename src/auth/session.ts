import { NotSignedInError } from '../output/errors';
import { discoverAuthServer } from './discovery';
import { refreshTokens, TokenRefusedError, type TokenSet } from './token-endpoint';
import { clearCredentials, loadCredentials, saveCredentials } from './token-store';

export interface SessionDeps {
  fetch: typeof fetch;
  now: () => number;
  dir?: string;
}

const MIN_VALIDITY_MS = 60_000;

/** A token valid for at least a minute; refreshes and stores the rotated pair when it is not. */
export async function accessTokenFor(host: string, deps?: Partial<SessionDeps>): Promise<string> {
  const fetchFn = deps?.fetch ?? fetch;
  const now = deps?.now ?? Date.now;
  const dir = deps?.dir;

  const credentials = await loadCredentials(host, dir);

  if (credentials === null) {
    throw new NotSignedInError(`Not signed in to ${host}. Run: primegraph auth sign-in`);
  }

  if (credentials.expiresAt - now() > MIN_VALIDITY_MS) {
    return credentials.accessToken;
  }

  const server = await discoverAuthServer(host, fetchFn);
  let tokens: TokenSet;

  try {
    tokens = await refreshTokens({
      tokenEndpoint: server.tokenEndpoint,
      clientId: credentials.clientId,
      refreshToken: credentials.refreshToken,
      fetch: fetchFn,
    });
  } catch (err) {
    if (err instanceof TokenRefusedError) {
      await clearCredentials(host, dir);
      throw new NotSignedInError(
        `The session on ${host} has ended (${err.reason}). Sign in again: primegraph auth sign-in`,
      );
    }
    throw err;
  }

  await saveCredentials({
    host,
    dir,
    credentials: {
      clientId: credentials.clientId,
      refreshToken: tokens.refreshToken,
      accessToken: tokens.accessToken,
      expiresAt: now() + tokens.expiresIn * 1000,
    },
  });

  return tokens.accessToken;
}

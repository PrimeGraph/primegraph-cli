import { discoverAuthServer, registerClient } from './discovery';
import { startLoopback } from './loopback';
import { codeChallengeOf, createCodeVerifier, createState } from './pkce';
import { exchangeCode } from './token-endpoint';
import { type Credentials, saveCredentials } from './token-store';

function authorizationUrl(args: {
  authorizationEndpoint: string;
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const url = new URL(args.authorizationEndpoint);
  url.searchParams.set('client_id', args.clientId);
  url.searchParams.set('redirect_uri', args.redirectUri);
  url.searchParams.set('state', args.state);
  url.searchParams.set('code_challenge', args.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('response_type', 'code');
  return url.toString();
}

async function openOrSay(args: {
  url: string;
  openBrowser: ((url: string) => Promise<void>) | null;
  print: (line: string) => void;
}): Promise<void> {
  if (args.openBrowser === null) {
    return;
  }

  try {
    await args.openBrowser(args.url);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    args.print(`Could not open a browser (${reason}); open the address above yourself.`);
  }
}

/** The OAuth authorization code flow with PKCE through the browser and a loopback redirect. */
export async function signIn(args: {
  host: string;
  openBrowser: ((url: string) => Promise<void>) | null;
  print: (line: string) => void;
  fetch?: typeof fetch;
  now?: () => number;
  dir?: string;
}): Promise<Credentials> {
  const fetchFn = args.fetch ?? fetch;
  const now = args.now ?? Date.now;

  const server = await discoverAuthServer(args.host, fetchFn);
  const state = createState();
  const codeVerifier = createCodeVerifier();
  const loopback = await startLoopback({ state });

  try {
    const clientId = await registerClient({
      registrationEndpoint: server.registrationEndpoint,
      redirectUri: loopback.redirectUri,
      fetch: fetchFn,
    });

    const url = authorizationUrl({
      authorizationEndpoint: server.authorizationEndpoint,
      clientId,
      redirectUri: loopback.redirectUri,
      state,
      codeChallenge: codeChallengeOf(codeVerifier),
    });

    args.print(`Open this address in a browser to sign in to ${args.host}:\n${url}`);
    await openOrSay({ url, openBrowser: args.openBrowser, print: args.print });

    const tokens = await exchangeCode({
      tokenEndpoint: server.tokenEndpoint,
      clientId,
      code: await loopback.code,
      codeVerifier,
      redirectUri: loopback.redirectUri,
      fetch: fetchFn,
    });

    const credentials: Credentials = {
      clientId,
      refreshToken: tokens.refreshToken,
      accessToken: tokens.accessToken,
      expiresAt: now() + tokens.expiresIn * 1000,
    };

    await saveCredentials({ host: args.host, credentials, dir: args.dir });
    return credentials;
  } finally {
    loopback.close();
  }
}

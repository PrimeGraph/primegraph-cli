import { isRecord, send, stringField } from './http';
import { CliError } from '../output/errors';

export interface TokenSet {
  accessToken: string;
  refreshToken: string;
  /** Seconds the access token stays valid. */
  expiresIn: number;
}

/** The server refused the presented grant itself (400); the stored session is over. */
export class TokenRefusedError extends CliError {
  /** The server's own words: `error_description`, else `error`. */
  readonly reason: string;

  constructor(reason: string) {
    super(`The server refused the token request: ${reason}`);
    this.reason = reason;
    this.name = 'TokenRefusedError';
  }
}

function tokenSetOf(body: unknown): TokenSet | null {
  const accessToken = stringField(body, 'access_token');
  const refreshToken = stringField(body, 'refresh_token');
  const expiresIn = isRecord(body) ? body['expires_in'] : null;

  if (accessToken === null || refreshToken === null || typeof expiresIn !== 'number') {
    return null;
  }

  return { accessToken, refreshToken, expiresIn };
}

async function requestTokens(args: {
  tokenEndpoint: string;
  form: Record<string, string>;
  fetch: typeof fetch;
}): Promise<TokenSet> {
  const answer = await send({
    fetch: args.fetch,
    url: args.tokenEndpoint,
    what: 'token endpoint',
    init: {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
      },
      body: new URLSearchParams(args.form).toString(),
    },
  });

  if (answer.status === 400) {
    const reason =
      stringField(answer.body, 'error_description') ??
      stringField(answer.body, 'error') ??
      'refused';
    throw new TokenRefusedError(reason);
  }

  const tokens = answer.status === 200 ? tokenSetOf(answer.body) : null;

  if (tokens === null) {
    throw new CliError(
      `The token endpoint at ${args.tokenEndpoint} failed (status ${answer.status}); try again`,
    );
  }

  return tokens;
}

export function exchangeCode(args: {
  tokenEndpoint: string;
  clientId: string;
  code: string;
  codeVerifier: string;
  redirectUri: string;
  fetch: typeof fetch;
}): Promise<TokenSet> {
  return requestTokens({
    tokenEndpoint: args.tokenEndpoint,
    fetch: args.fetch,
    form: {
      grant_type: 'authorization_code',
      code: args.code,
      code_verifier: args.codeVerifier,
      redirect_uri: args.redirectUri,
      client_id: args.clientId,
    },
  });
}

export function refreshTokens(args: {
  tokenEndpoint: string;
  clientId: string;
  refreshToken: string;
  fetch: typeof fetch;
}): Promise<TokenSet> {
  return requestTokens({
    tokenEndpoint: args.tokenEndpoint,
    fetch: args.fetch,
    form: {
      grant_type: 'refresh_token',
      refresh_token: args.refreshToken,
      client_id: args.clientId,
    },
  });
}

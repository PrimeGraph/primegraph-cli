import { CliError } from '../output/errors';
import { send, stringField } from './http';

export interface AuthServer {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint: string;
}

const METADATA_PATH = '/.well-known/oauth-authorization-server';

function endpoint(body: unknown, field: string, url: string): string {
  const value = stringField(body, field);

  if (value === null) {
    throw new CliError(`The authorization server metadata at ${url} has no ${field}`);
  }

  return value;
}

export async function discoverAuthServer(host: string, fetchFn: typeof fetch): Promise<AuthServer> {
  const url = `${host}${METADATA_PATH}`;
  const answer = await send({ fetch: fetchFn, url, init: { method: 'GET' }, what: 'server' });

  if (answer.status !== 200) {
    throw new CliError(`The server at ${host} answered ${answer.status} to ${METADATA_PATH}`);
  }

  return {
    authorizationEndpoint: endpoint(answer.body, 'authorization_endpoint', url),
    tokenEndpoint: endpoint(answer.body, 'token_endpoint', url),
    registrationEndpoint: endpoint(answer.body, 'registration_endpoint', url),
  };
}

/** Dynamic client registration of a public client (no secret) that redirects to the loopback. */
export async function registerClient(args: {
  registrationEndpoint: string;
  redirectUri: string;
  fetch: typeof fetch;
}): Promise<string> {
  const answer = await send({
    fetch: args.fetch,
    url: args.registrationEndpoint,
    what: 'registration endpoint',
    init: {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        client_name: 'PrimeGraph CLI',
        redirect_uris: [args.redirectUri],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      }),
    },
  });

  const clientId = stringField(answer.body, 'client_id');

  if (answer.status >= 300 || clientId === null) {
    throw new CliError(
      `Could not register the CLI at ${args.registrationEndpoint} (status ${answer.status})`,
    );
  }

  return clientId;
}

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import { CliError } from '../output/errors';

export const LOOPBACK_TIMEOUT_MS = 5 * 60 * 1000;

const HOST = '127.0.0.1';
const CALLBACK_PATH = '/callback';

export interface Loopback {
  redirectUri: string;
  /** Settles with the first callback; the listener is closed by then. */
  code: Promise<string>;
  close: () => void;
}

type Outcome = { kind: 'code'; code: string } | { kind: 'error'; message: string };

function outcomeOf(query: URLSearchParams, state: string): Outcome {
  if (query.get('state') !== state) {
    return { kind: 'error', message: 'Sign-in failed: the callback carried a different state' };
  }

  const error = query.get('error');

  if (error !== null) {
    const description = query.get('error_description');
    const detail = description ? `${error}: ${description}` : error;
    return { kind: 'error', message: `Sign-in was refused (${detail})` };
  }

  const code = query.get('code');

  if (!code) {
    return { kind: 'error', message: 'Sign-in failed: the callback carried no code' };
  }

  return { kind: 'code', code };
}

function page(title: string, text: string): string {
  return (
    `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title></head>` +
    `<body><h1>${title}</h1><p>${text}</p></body></html>`
  );
}

function answer(response: ServerResponse, status: number, body: string): void {
  response.writeHead(status, { 'content-type': 'text/html; charset=utf-8', connection: 'close' });
  response.end(body);
}

/**
 * A one-shot listener for the OAuth redirect: the first request to /callback settles `code`,
 * whatever it carries, and closes the listener.
 */
export async function startLoopback(args: {
  state: string;
  timeoutMs?: number;
}): Promise<Loopback> {
  const server = createServer();
  let settle: (outcome: Outcome) => void = () => undefined;

  const code = new Promise<string>((resolve, reject) => {
    settle = (outcome) => {
      clearTimeout(timer);
      close();
      if (outcome.kind === 'code') {
        resolve(outcome.code);
      } else {
        reject(new CliError(outcome.message));
      }
    };
  });

  const close = (): void => {
    server.close();
    server.closeAllConnections();
  };

  const timer = setTimeout(() => {
    settle({ kind: 'error', message: 'Sign-in timed out waiting for the browser' });
  }, args.timeoutMs ?? LOOPBACK_TIMEOUT_MS);

  server.on('request', (request: IncomingMessage, response: ServerResponse) => {
    const url = new URL(request.url ?? '/', `http://${HOST}`);

    if (url.pathname !== CALLBACK_PATH) {
      answer(response, 404, page('Not found', 'This address only receives the sign-in.'));
      return;
    }

    const outcome = outcomeOf(url.searchParams, args.state);

    if (outcome.kind === 'code') {
      answer(
        response,
        200,
        page('Signed in', 'You can close this tab and return to the terminal.'),
      );
    } else {
      answer(response, 400, page('Sign-in failed', 'Return to the terminal for the details.'));
    }

    response.on('finish', () => settle(outcome));
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, HOST, () => resolve());
  });

  const { port } = server.address() as AddressInfo;

  return {
    redirectUri: `http://${HOST}:${port}${CALLBACK_PATH}`,
    code,
    close: () => {
      clearTimeout(timer);
      close();
    },
  };
}

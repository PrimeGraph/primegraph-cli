import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import {
  StreamableHTTPClientTransport,
  StreamableHTTPError,
} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { McpError } from '@modelcontextprotocol/sdk/types.js';

import { accessTokenFor } from '../auth/session';
import { MCP_URL_VARIABLE, mcpEndpoint } from '../config/host';
import { CliError, NotSignedInError } from '../output/errors';

/** A tool call the server answered with `isError`, or refused as a protocol error. */
export class ToolFailedError extends CliError {
  constructor(message: string) {
    super(message);
    this.name = 'ToolFailedError';
  }
}

export type ToolCaller = (name: string, args: Record<string, unknown>) => Promise<unknown>;

export interface ToolCallerHandle extends ToolCaller {
  close(): Promise<void>;
  listTools(): Promise<{ tools: unknown[] }>;
}

type Fetch = (url: string | URL, init?: RequestInit) => Promise<Response>;

const CLIENT_INFO = { name: 'primegraph-cli', version: '0' };

const UNAUTHORIZED = 401;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const RETRY_DELAY_MS = 500;

/** The texts Node's fetch and its socket layer fail with when no answer arrives. */
const NETWORK_FAILURE =
  /fetch failed|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|socket hang up/u;

function isNetworkError(error: unknown): boolean {
  if (
    error instanceof CliError ||
    error instanceof McpError ||
    error instanceof StreamableHTTPError
  ) {
    return false;
  }
  if (!(error instanceof Error)) {
    return false;
  }
  const cause = error.cause instanceof Error ? error.cause.message : '';
  return NETWORK_FAILURE.test(`${error.message} ${cause}`);
}

const MAX_SESSION_RECOVERIES = 3;

const NOT_FOUND = 404;

const LOST_SESSION = /Server not initialized|Session not found/iu;

/**
 * A request the server refused before running it because it does not know the session: the
 * sessions live in the memory of one server instance, and another instance answered.
 */
export function isLostSession(error: unknown): boolean {
  if (error instanceof StreamableHTTPError) {
    return error.code === NOT_FOUND || LOST_SESSION.test(error.message);
  }
  return error instanceof McpError && LOST_SESSION.test(error.message);
}

function failureOf(error: unknown, endpoint: string): Error {
  if (error instanceof CliError) {
    return error;
  }
  if (error instanceof McpError) {
    return new ToolFailedError(error.message);
  }
  if (error instanceof StreamableHTTPError && error.code === UNAUTHORIZED) {
    return new NotSignedInError('The server refused the session. Run: primegraph auth sign-in');
  }
  if (isNetworkError(error)) {
    return new CliError(
      `Cannot reach the MCP server at ${endpoint}: ${messageOf(error)}. Check the network ` +
        `connection, or ${MCP_URL_VARIABLE} if it points the CLI at another server.`,
    );
  }
  return new CliError(`The MCP server at ${endpoint} failed: ${messageOf(error)}`);
}

/**
 * How long one tool call may run. A compile or an import runs within its call and takes minutes,
 * far past the minute the SDK allows by default.
 */
const CALL_TIMEOUT_MS = 30 * 60 * 1000;

/** The JSON of the first text item of a tool answer, or the raw text when it is not JSON. */
function answerOf(result: Record<string, unknown>): unknown {
  const content = Array.isArray(result['content']) ? (result['content'] as unknown[]) : [];
  const item = content.find(
    (entry): entry is { type: 'text'; text: string } =>
      typeof entry === 'object' &&
      entry !== null &&
      (entry as { type?: unknown }).type === 'text' &&
      typeof (entry as { text?: unknown }).text === 'string',
  );
  const text = item?.text ?? null;

  if (result['isError'] === true) {
    throw new ToolFailedError(text ?? 'The tool failed without a message');
  }
  if (text === null) {
    return null;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function bearerFetch(args: { token: () => Promise<string>; fetch: Fetch }): Fetch {
  return async (url, init) => {
    const headers = new Headers(init?.headers);
    headers.set('Authorization', `Bearer ${await args.token()}`);
    return args.fetch(url, { ...init, headers });
  };
}

/**
 * Calls tools of the server over one Streamable HTTP connection, opened on the first call. The
 * token is asked for on every request, so a token renewed while the process runs is used. A
 * handshake that fails on the network is tried once more; a tool call never is, since one that
 * reached the server must not run twice.
 */
export function createToolCaller(args: {
  host: string;
  /** The bearer token of a request; the stored session of the host when absent. */
  token?: () => Promise<string>;
  fetch?: Fetch;
  sleep?: (ms: number) => Promise<void>;
}): ToolCallerHandle {
  const endpoint = mcpEndpoint(args.host);
  const token = args.token ?? (() => accessTokenFor(args.host));
  const sleep =
    args.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let connection: Promise<Client> | null = null;

  const open = async (): Promise<Client> => {
    const client = new Client(CLIENT_INFO);
    const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
      fetch: bearerFetch({ token, fetch: args.fetch ?? fetch }),
    });
    await client.connect(transport);
    return client;
  };

  const openWithRetry = async (): Promise<Client> => {
    try {
      return await open();
    } catch (error) {
      if (!isNetworkError(error)) {
        throw error;
      }
      await sleep(RETRY_DELAY_MS);
      return open();
    }
  };

  const connect = (): Promise<Client> => {
    if (connection === null) {
      connection = openWithRetry();
      connection.catch(() => {
        connection = null;
      });
    }
    return connection;
  };

  const drop = async (pending: Promise<Client>): Promise<void> => {
    if (connection === pending) {
      connection = null;
    }
    try {
      await (await pending).close();
    } catch {
      // A connection that never opened has nothing to close.
    }
  };

  /** Resends only a request the server refused for an unknown session, on a new session. */
  const withSession = async <T>(work: (client: Client) => Promise<T>): Promise<T> => {
    for (let recovery = 0; recovery <= MAX_SESSION_RECOVERIES; recovery++) {
      const pending = connect();
      try {
        return await work(await pending);
      } catch (error) {
        if (!isLostSession(error)) {
          throw error;
        }
        await drop(pending);
      }
    }
    throw new CliError(
      `The MCP server at ${endpoint} lost the session ${MAX_SESSION_RECOVERIES + 1} times in a ` +
        'row; try again in a moment.',
    );
  };

  const withClient = async <T>(work: (client: Client) => Promise<T>): Promise<T> => {
    try {
      return await withSession(work);
    } catch (error) {
      throw failureOf(error, endpoint);
    }
  };

  const call = async (name: string, toolArgs: Record<string, unknown>): Promise<unknown> => {
    const result = await withClient((client) =>
      client.callTool({ name, arguments: toolArgs }, undefined, { timeout: CALL_TIMEOUT_MS }),
    );
    return answerOf(result);
  };

  const listTools = (): Promise<{ tools: unknown[] }> =>
    withClient(async (client) => {
      const tools: unknown[] = [];
      let cursor: string | undefined;
      do {
        const page = await client.listTools(cursor === undefined ? {} : { cursor });
        tools.push(...page.tools);
        cursor = page.nextCursor;
      } while (cursor !== undefined);
      return { tools };
    });

  /** Tells the server the session is over, so it does not keep one per finished command. */
  const endSession = async (pending: Promise<Client>): Promise<void> => {
    try {
      const transport = (await pending).transport;
      if (transport instanceof StreamableHTTPClientTransport) {
        await transport.terminateSession();
      }
    } catch {
      // A session the server no longer knows, or cannot be reached for, needs no farewell.
    }
  };

  const close = async (): Promise<void> => {
    if (connection !== null) {
      const pending = connection;
      await endSession(pending);
      await drop(pending);
    }
  };

  return Object.assign(call, { close, listTools });
}

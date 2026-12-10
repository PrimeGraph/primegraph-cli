import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import {
  StreamableHTTPClientTransport,
  StreamableHTTPError,
} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { McpError } from '@modelcontextprotocol/sdk/types.js';

import { accessTokenFor } from '../auth/session';
import { mcpEndpoint } from '../config/host';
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
 * token is asked for on every request, so a token renewed while the process runs is used.
 */
export function createToolCaller(args: {
  host: string;
  /** The bearer token of a request; the stored session of the host when absent. */
  token?: () => Promise<string>;
  fetch?: Fetch;
}): ToolCallerHandle {
  const endpoint = mcpEndpoint(args.host);
  const token = args.token ?? (() => accessTokenFor(args.host));
  let connection: Promise<Client> | null = null;

  const connect = (): Promise<Client> => {
    if (connection === null) {
      const client = new Client(CLIENT_INFO);
      const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
        fetch: bearerFetch({ token, fetch: args.fetch ?? fetch }),
      });
      connection = client.connect(transport).then(() => client);
      connection.catch(() => {
        connection = null;
      });
    }
    return connection;
  };

  const withClient = async <T>(work: (client: Client) => Promise<T>): Promise<T> => {
    try {
      return await work(await connect());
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

  const close = async (): Promise<void> => {
    if (connection === null) {
      return;
    }
    const pending = connection;
    connection = null;
    try {
      await (await pending).close();
    } catch {
      // A connection that never opened has nothing to close.
    }
  };

  return Object.assign(call, { close, listTools });
}

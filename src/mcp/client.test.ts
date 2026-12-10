import { StreamableHTTPError } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
} from '@modelcontextprotocol/sdk/types.js';
import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';

import { createToolCaller, isLostSession, ToolFailedError } from './client';
import { CliError, NotSignedInError } from '../output/errors';

interface Fixture {
  host: string;
  authorizations: string[];
  closedSessions: string[];
  stop: () => Promise<void>;
}

function mcpServer(executed: string[] = []): Server {
  const server = new Server({ name: 'test', version: '1' }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: [{ name: 'echo', description: 'Echo.', inputSchema: { type: 'object' } }],
  }));
  server.setRequestHandler(CallToolRequestSchema, (request) => {
    executed.push(request.params.name);
    switch (request.params.name) {
      case 'echo':
        return {
          content: [{ type: 'text', text: JSON.stringify({ got: request.params.arguments }) }],
        };
      case 'plain':
        return { content: [{ type: 'text', text: 'not json' }] };
      case 'denied':
        return { content: [{ type: 'text', text: 'Access denied' }], isError: true };
      default:
        throw new McpError(ErrorCode.InvalidParams, `Tool ${request.params.name} not found`);
    }
  });
  return server;
}

async function startServer(accepted: (authorization: string) => boolean): Promise<Fixture> {
  const authorizations: string[] = [];
  const closedSessions: string[] = [];
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: () => randomUUID(),
    onsessionclosed: (sessionId) => {
      closedSessions.push(sessionId);
    },
  });
  await mcpServer().connect(transport);

  const http: HttpServer = createServer((req, res) => {
    const authorization = req.headers.authorization ?? '';
    authorizations.push(authorization);
    if (!accepted(authorization)) {
      res.writeHead(401).end();
      return;
    }
    void transport.handleRequest(req, res);
  });
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  const { port } = http.address() as AddressInfo;

  return {
    host: `http://127.0.0.1:${port}`,
    authorizations,
    closedSessions,
    stop: async () => {
      await transport.close();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}

const stops: (() => Promise<void>)[] = [];

async function fixture(
  accepted: (authorization: string) => boolean = () => true,
): Promise<Fixture> {
  const started = await startServer(accepted);
  stops.push(started.stop);
  return started;
}

afterEach(async () => {
  for (const stop of stops.splice(0)) {
    await stop();
  }
});

describe('createToolCaller', () => {
  it('answers the parsed JSON of the text content and sends the bearer token', async () => {
    const server = await fixture();
    const call = createToolCaller({ host: server.host, token: () => Promise.resolve('t1') });

    await expect(call('echo', { a: 1 })).resolves.toEqual({ got: { a: 1 } });
    await call.close();

    expect(server.authorizations.length).toBeGreaterThan(0);
    expect(new Set(server.authorizations)).toEqual(new Set(['Bearer t1']));
  });

  it('ends its session on the server when it closes', async () => {
    const server = await fixture();
    const call = createToolCaller({ host: server.host, token: () => Promise.resolve('t1') });

    await call('echo', {});
    expect(server.closedSessions).toHaveLength(0);
    await call.close();

    expect(server.closedSessions).toHaveLength(1);
  });

  it('falls back to the raw text when the answer is not JSON', async () => {
    const server = await fixture();
    const call = createToolCaller({ host: server.host, token: () => Promise.resolve('t') });

    await expect(call('plain', {})).resolves.toBe('not json');
    await call.close();
  });

  it('turns isError and a protocol error into ToolFailedError with the server text', async () => {
    const server = await fixture();
    const call = createToolCaller({ host: server.host, token: () => Promise.resolve('t') });

    await expect(call('denied', {})).rejects.toThrow(new ToolFailedError('Access denied'));
    await expect(call('gone', {})).rejects.toBeInstanceOf(ToolFailedError);
    await expect(call('gone', {})).rejects.toThrow(/Tool gone not found/u);
    await call.close();
  });

  it('asks for the token on every request, so a renewed token is used', async () => {
    const server = await fixture();
    let issued = 0;
    const call = createToolCaller({
      host: server.host,
      token: () => {
        issued += 1;
        return Promise.resolve(`t${issued}`);
      },
    });

    await call('echo', {});
    await call('echo', {});
    await call.close();

    expect(issued).toBeGreaterThan(2);
    expect(server.authorizations.at(-1)).not.toBe('Bearer t1');
  });

  it('lists the tools of the server', async () => {
    const server = await fixture();
    const call = createToolCaller({ host: server.host, token: () => Promise.resolve('t') });

    const listed = await call.listTools();
    await call.close();

    expect(listed.tools).toEqual([
      { name: 'echo', description: 'Echo.', inputSchema: { type: 'object' } },
    ]);
  });

  it('reports a refused token as not signed in', async () => {
    const server = await fixture((authorization) => authorization === 'Bearer good');
    const call = createToolCaller({ host: server.host, token: () => Promise.resolve('bad') });

    await expect(call('echo', {})).rejects.toBeInstanceOf(NotSignedInError);
    await call.close();
  });

  it('passes a failure of the token source through unchanged', async () => {
    const server = await fixture();
    const call = createToolCaller({
      host: server.host,
      token: () => Promise.reject(new NotSignedInError()),
    });

    await expect(call('echo', {})).rejects.toBeInstanceOf(NotSignedInError);
    await call.close();
  });

  it('reports an unreachable server as a CliError naming the endpoint', async () => {
    const server = await fixture();
    await server.stop();
    stops.length = 0;
    const call = createToolCaller({ host: server.host, token: () => Promise.resolve('t') });

    const failure = call('echo', {});
    await expect(failure).rejects.toBeInstanceOf(CliError);
    await expect(failure).rejects.toThrow(`${server.host}/mcp`);
    await call.close();
  });

  it('closes without a connection as a no-op', async () => {
    const call = createToolCaller({
      host: 'http://127.0.0.1:9',
      token: () => Promise.resolve('t'),
    });
    await expect(call.close()).resolves.toBeUndefined();
  });
});

type Verdict = 'lost' | 'boom' | null;

interface SessionFixture {
  host: string;
  /** The tools the server ran. */
  executed: string[];
  /** The tools/call requests that reached the HTTP layer. */
  callPosts: number;
  initializations: number;
}

const LOST_SESSION_BODY = JSON.stringify({
  jsonrpc: '2.0',
  error: { code: -32000, message: 'Bad Request: Server not initialized' },
  id: null,
});

async function bodyOf(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text === '' ? undefined : (JSON.parse(text) as unknown);
}

function methodOf(body: unknown): string | null {
  if (typeof body === 'object' && body !== null && 'method' in body) {
    return String((body as { method: unknown }).method);
  }
  return null;
}

/**
 * A server with one MCP session per initialize, as a fleet of instances behind one URL looks to
 * a client; `intercept` may refuse a tools/call before it reaches the session.
 */
async function sessionFixture(intercept: (call: number) => Verdict): Promise<SessionFixture> {
  const state: SessionFixture = { host: '', executed: [], callPosts: 0, initializations: 0 };
  const sessions = new Map<string, StreamableHTTPServerTransport>();

  const route = async (
    req: IncomingMessage,
    body: unknown,
  ): Promise<StreamableHTTPServerTransport> => {
    const id = req.headers['mcp-session-id'];
    const known = typeof id === 'string' ? sessions.get(id) : undefined;
    if (known !== undefined) {
      return known;
    }
    state.initializations += methodOf(body) === 'initialize' ? 1 : 0;
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (sessionId) => {
        sessions.set(sessionId, transport);
      },
    });
    await mcpServer(state.executed).connect(transport);
    return transport;
  };

  const http = createServer((req, res) => {
    void (async () => {
      const body = await bodyOf(req);
      if (methodOf(body) === 'tools/call') {
        state.callPosts += 1;
        const verdict = intercept(state.callPosts);
        if (verdict === 'lost') {
          res.writeHead(400, { 'content-type': 'application/json' }).end(LOST_SESSION_BODY);
          return;
        }
        if (verdict === 'boom') {
          res.writeHead(500).end('boom');
          return;
        }
      }
      await (await route(req, body)).handleRequest(req, res, body);
    })();
  });
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  const { port } = http.address() as AddressInfo;
  state.host = `http://127.0.0.1:${port}`;
  stops.push(async () => {
    for (const transport of sessions.values()) {
      await transport.close();
    }
    http.closeAllConnections();
    await new Promise<void>((resolve) => http.close(() => resolve()));
  });
  return state;
}

describe('connection retry', () => {
  function bodyText(init: RequestInit | undefined): string {
    return typeof init?.body === 'string' ? init.body : '';
  }

  it('retries a handshake that failed on the network once, after a pause', async () => {
    const server = await fixture();
    const sleeps: number[] = [];
    let failures = 1;
    const call = createToolCaller({
      host: server.host,
      token: () => Promise.resolve('t'),
      sleep: (ms) => {
        sleeps.push(ms);
        return Promise.resolve();
      },
      fetch: (url, init) => {
        if (failures > 0) {
          failures -= 1;
          return Promise.reject(new TypeError('fetch failed'));
        }
        return fetch(url, init);
      },
    });

    await expect(call('echo', { a: 1 })).resolves.toEqual({ got: { a: 1 } });
    await call.close();
    expect(sleeps).toEqual([500]);
  });

  it('reports a second network failure naming the endpoint and PRIMEGRAPH_MCP_URL', async () => {
    let initializes = 0;
    const call = createToolCaller({
      host: 'http://127.0.0.1:9',
      token: () => Promise.resolve('t'),
      sleep: () => Promise.resolve(),
      fetch: (_url, init) => {
        initializes += bodyText(init).includes('"initialize"') ? 1 : 0;
        return Promise.reject(new TypeError('fetch failed'));
      },
    });

    const failure = call('echo', {});
    await expect(failure).rejects.toBeInstanceOf(CliError);
    await expect(failure).rejects.toThrow(/http:\/\/127\.0\.0\.1:9\/mcp.*PRIMEGRAPH_MCP_URL/su);
    expect(initializes).toBe(2);
    await call.close();
  });

  it('never resends a tool call that failed on the network', async () => {
    const server = await fixture();
    const sleeps: number[] = [];
    let callPosts = 0;
    const call = createToolCaller({
      host: server.host,
      token: () => Promise.resolve('t'),
      sleep: (ms) => {
        sleeps.push(ms);
        return Promise.resolve();
      },
      fetch: (url, init) => {
        if (bodyText(init).includes('"tools/call"')) {
          callPosts += 1;
          return Promise.reject(new TypeError('fetch failed'));
        }
        return fetch(url, init);
      },
    });

    await expect(call('echo', {})).rejects.toThrow(/Check the network/u);
    await call.close();
    expect(callPosts).toBe(1);
    expect(sleeps).toEqual([]);
  });
});

describe('lost session recovery', () => {
  it('opens a new session and resends a call the server refused for an unknown session', async () => {
    const server = await sessionFixture((post) => (post === 1 ? 'lost' : null));
    const call = createToolCaller({ host: server.host, token: () => Promise.resolve('t') });

    await expect(call('echo', { a: 1 })).resolves.toEqual({ got: { a: 1 } });
    await call.close();
    expect(server.initializations).toBe(2);
    expect(server.callPosts).toBe(2);
    expect(server.executed).toEqual(['echo']);
  });

  it('never resends a call that failed otherwise', async () => {
    const server = await sessionFixture(() => 'boom');
    const call = createToolCaller({ host: server.host, token: () => Promise.resolve('t') });

    await expect(call('echo', {})).rejects.toBeInstanceOf(CliError);
    await call.close();
    expect(server.callPosts).toBe(1);
    expect(server.initializations).toBe(1);
  });

  it('gives up after three recoveries in a row', async () => {
    const server = await sessionFixture(() => 'lost');
    const call = createToolCaller({ host: server.host, token: () => Promise.resolve('t') });

    const failure = call('echo', {});
    await expect(failure).rejects.toBeInstanceOf(CliError);
    await expect(failure).rejects.toThrow(/lost the session 4 times/u);
    await call.close();
    expect(server.callPosts).toBe(4);
    expect(server.executed).toEqual([]);
  });
});

describe('isLostSession', () => {
  it('matches an unknown session and nothing else', () => {
    expect(
      isLostSession(
        new StreamableHTTPError(400, `Error POSTing to endpoint: ${LOST_SESSION_BODY}`),
      ),
    ).toBe(true);
    expect(isLostSession(new StreamableHTTPError(404, 'Session not found'))).toBe(true);
    expect(isLostSession(new McpError(-32000, 'Bad Request: Server not initialized'))).toBe(true);
    expect(isLostSession(new StreamableHTTPError(500, 'boom'))).toBe(false);
    expect(isLostSession(new McpError(ErrorCode.InvalidParams, 'Tool x not found'))).toBe(false);
    expect(isLostSession(new TypeError('fetch failed'))).toBe(false);
  });
});

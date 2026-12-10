import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
} from '@modelcontextprotocol/sdk/types.js';
import { afterEach, describe, expect, it } from 'vitest';

import { CliError, NotSignedInError } from '../output/errors';

import { createToolCaller, ToolFailedError } from './client';

interface Fixture {
  host: string;
  authorizations: string[];
  stop: () => Promise<void>;
}

function mcpServer(): Server {
  const server = new Server({ name: 'test', version: '1' }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: [{ name: 'echo', description: 'Echo.', inputSchema: { type: 'object' } }],
  }));
  server.setRequestHandler(CallToolRequestSchema, (request) => {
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
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: () => randomUUID() });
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

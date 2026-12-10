import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { create, WriteEntry } from 'tar';

import type { ToolCallerHandle } from '../mcp/client';

export interface ArchiveFile {
  path: string;
  body: string;
}

/** A real `.tar.gz` of the given files, each folder entry included. */
export async function tarGzOf(files: ArchiveFile[]): Promise<Uint8Array> {
  const folders = new Set<string>();
  for (const file of files) {
    const parts = file.path.split('/');
    for (let depth = 1; depth < parts.length; depth++) {
      folders.add(`${parts.slice(0, depth).join('/')}/`);
    }
  }
  const entries = [
    ...[...folders].sort().map((path) => new WriteEntry({ path, type: 'Directory' }, '')),
    ...files.map((file) => new WriteEntry({ path: file.path, type: 'File' }, file.body)),
  ];
  return new Uint8Array(await new Response(create({ gzip: true }, entries)).arrayBuffer());
}

export interface ArchiveServer {
  /** The link of a served file. */
  url: (name: string) => string;
  stop: () => Promise<void>;
}

/** Serves bytes by name on 127.0.0.1; any other path answers 404. */
export async function serveFiles(files: Record<string, Uint8Array>): Promise<ArchiveServer> {
  const server = createServer((req, res) => {
    const name = decodeURIComponent((req.url ?? '/').slice(1));
    const body = files[name];
    if (body === undefined) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/gzip' }).end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: (name) => `http://127.0.0.1:${port}/${encodeURIComponent(name)}`,
    stop: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}

export interface RecordedCall {
  name: string;
  args: Record<string, unknown>;
}

/** A tool caller that records each call and answers through `answer`. */
export function fakeCaller(answer: (call: RecordedCall) => unknown): {
  call: ToolCallerHandle;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  const call = Object.assign(
    (name: string, args: Record<string, unknown>) => {
      const recorded = { name, args };
      calls.push(recorded);
      try {
        return Promise.resolve(answer(recorded));
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
    },
    {
      close: () => Promise.resolve(),
      listTools: () => Promise.resolve({ tools: [] }),
    },
  );
  return { call, calls };
}

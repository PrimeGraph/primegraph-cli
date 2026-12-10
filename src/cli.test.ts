import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { type CliDeps, runCli } from './cli';
import type { ToolManifest } from './commands/manifest';
import type { Placement } from './commands/resource-map';
import { CliError } from './output/errors';
import { fakeCaller, type RecordedCall, serveFiles, tarGzOf } from './testing/archive-server';

const MANIFEST: ToolManifest = {
  tools: [
    {
      name: 'rename_project',
      description: 'Rename the project. The name is trimmed.',
      params: [
        {
          name: 'projectId',
          kind: 'string',
          required: true,
          nullable: false,
          enum: null,
          description: 'Project ID',
        },
        {
          name: 'newName',
          kind: 'string',
          required: true,
          nullable: false,
          enum: null,
          description: 'The name',
        },
      ],
      filePaths: [],
    },
  ],
};

const MAP: Record<string, Placement[]> = {
  rename_project: [{ path: ['project', 'rename'] }],
};

describe('runCli', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'primegraph cli ñ-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  interface Run {
    code: number;
    out: string[];
    err: string[];
    calls: RecordedCall[];
    closed: boolean;
  }

  async function run(
    argv: string[],
    answer: (call: RecordedCall) => unknown = () => ({ ok: true }),
  ): Promise<Run> {
    const out: string[] = [];
    const err: string[] = [];
    const fake = fakeCaller(answer);
    let closed = false;
    const call = Object.assign(fake.call, {
      close: () => {
        closed = true;
        return Promise.resolve();
      },
    });
    const deps: Partial<CliDeps> = {
      call,
      print: (text) => out.push(text),
      printError: (text) => err.push(text),
      sleep: () => Promise.resolve(),
      manifest: MANIFEST,
      map: MAP,
    };
    const code = await runCli({
      argv,
      env: { PRIMEGRAPH_CONFIG_DIR: dir, PRIMEGRAPH_MCP_URL: 'https://mcp.example.test' },
      deps,
    });
    return { code, out, err, calls: fake.calls, closed };
  }

  it('prints the package version for the root --version', async () => {
    const pkg = createRequire(import.meta.url)('../package.json') as { version: string };
    const result = await run(['--version']);
    expect(result).toMatchObject({ code: 0, out: [pkg.version], err: [] });
  });

  it('runs a generated command with the assembled arguments and the format', async () => {
    const result = await run([
      'project',
      'rename',
      '--project',
      'p-1',
      '--new-name',
      'Shop',
      '--format',
      'json',
    ]);
    expect(result.calls).toEqual([
      { name: 'rename_project', args: { projectId: 'p-1', newName: 'Shop' } },
    ]);
    expect(JSON.parse(result.out.join('\n'))).toEqual({ ok: true });
    expect(result.code).toBe(0);
    expect(result.closed).toBe(true);
  });

  it('takes the default project of the host set through config', async () => {
    expect((await run(['config', 'set', 'project', 'p-default'])).code).toBe(0);
    const shown = await run(['config', 'get', '--format', 'json']);
    expect(JSON.parse(shown.out.join('\n'))).toEqual({
      host: 'https://mcp.example.test',
      project: 'p-default',
    });
    const result = await run(['project', 'rename', '--new-name', 'Shop']);
    expect(result.calls[0]?.args).toEqual({ projectId: 'p-default', newName: 'Shop' });
  });

  it('exits 1 on a refusal of the product, after printing it', async () => {
    const refusal = {
      valid: false,
      errorCount: 1,
      errors: [{ path: 'newName', message: 'blank' }],
    };
    const result = await run(
      ['project', 'rename', '--project', 'p', '--new-name', ' '],
      () => refusal,
    );
    expect(result.code).toBe(1);
    expect(result.out.join('\n')).toContain('message: blank');
  });

  it('calls a tool the manifest does not hold through mcp call', async () => {
    const result = await run(['mcp', 'call', 'brand_new_tool', '--input', '{"a":1}']);
    expect(result.calls).toEqual([{ name: 'brand_new_tool', args: { a: 1 } }]);
    expect(result.code).toBe(0);
  });

  it('exits 1 on a refusal answered to mcp call', async () => {
    const result = await run(['mcp', 'call', 'any'], () => ({ valid: false, errors: [] }));
    expect(result.code).toBe(1);
  });

  it('prints a CliError on stderr and exits with its code', async () => {
    const result = await run(['project', 'rename', '--project', 'p', '--new-name', 'x'], () => {
      throw new CliError('Access denied');
    });
    expect(result).toMatchObject({ code: 1, out: [], err: ['Access denied'], closed: true });
  });

  it('exits 2 with a hint on a command line yargs refuses', async () => {
    for (const argv of [[], ['nope'], ['project', 'rename', '--bogus']]) {
      const result = await run(argv);
      expect(result.code).toBe(2);
      expect(result.err.join('\n')).toMatch(/--help/u);
      expect(result.calls).toEqual([]);
    }
  });

  it('pulls the code of a graph end to end', async () => {
    const server = await serveFiles({
      'shop-2.0.0.tar.gz': await tarGzOf([{ path: 'shop-2.0.0/main.go', body: 'package main\n' }]),
    });
    try {
      const out = join(dir, 'my code');
      const result = await run(
        ['code', 'pull', '--project', 'p', '--graph', 'g', '--version', 'v-9', '--out', out],
        ({ name }) =>
          name === 'get_project_graph'
            ? {
                nodes: [{ entityId: 'g', graphKind: 'BackendGraph', versionId: 'v', name: 'Shop' }],
                next: null,
              }
            : {
                downloadUrl: server.url('shop-2.0.0.tar.gz'),
                filename: 'shop-2.0.0.tar.gz',
                bytes: 1,
              },
      );
      expect(result.code).toBe(0);
      expect(result.calls.at(-1)?.args).toMatchObject({ versionId: 'v-9', language: null });
      expect(await readFile(join(out, 'shop-2.0.0', 'main.go'), 'utf8')).toBe('package main\n');
      expect(result.out.join('\n')).toContain('shop-2.0.0');
    } finally {
      await server.stop();
    }
  });
});

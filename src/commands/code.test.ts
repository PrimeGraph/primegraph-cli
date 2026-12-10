import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import yargs from 'yargs';

import { codeCommand, normalizeLanguage } from './code';
import { CliError } from '../output/errors';
import {
  type ArchiveServer,
  fakeCaller,
  type RecordedCall,
  serveFiles,
  tarGzOf,
} from '../testing/archive-server';

const HOST = 'https://mcp.example.test';

const PAGES: Record<string, unknown> = {
  first: {
    projectGraphVersionId: 'pgv-1',
    total: 3,
    nodes: [{ entityId: 'g-models', graphKind: 'ModelsGraph', versionId: 'v-m', name: 'Shop' }],
    edges: [],
    next: 'cursor-2',
  },
  'cursor-2': {
    projectGraphVersionId: 'pgv-1',
    total: 3,
    nodes: [
      { entityId: 'g-back', graphKind: 'BackendGraph', versionId: 'v-head', name: 'Api' },
      { entityId: 'g-conn', graphKind: 'DatabaseConnectorGraph', versionId: 'v-c', name: 'Db' },
    ],
    edges: [],
    next: null,
  },
};

describe('normalizeLanguage', () => {
  it('accepts any letter case and refuses an unknown language', () => {
    expect(normalizeLanguage('typescript')).toBe('TypeScript');
    expect(normalizeLanguage('KOTLIN')).toBe('Kotlin');
    expect(() => normalizeLanguage('rust')).toThrow(CliError);
  });
});

describe('code pull', () => {
  let server: ArchiveServer;
  let dir: string;

  beforeAll(async () => {
    server = await serveFiles({
      'api-1.0.0.tar.gz': await tarGzOf([
        { path: 'api-1.0.0/package.json', body: '{"name":"api"}' },
        { path: 'api-1.0.0/src/index.ts', body: 'export {};\n' },
      ]),
      'project.tar.gz': await tarGzOf([{ path: 'monorepo/README.md', body: '# shop\n' }]),
    });
  });

  afterAll(async () => {
    await server.stop();
  });

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'primegraph code é-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  interface Harness {
    lines: string[];
    progress: string[];
    codes: number[];
    calls: RecordedCall[];
    run: (argv: string[]) => Promise<unknown>;
  }

  function harness(answer: (call: RecordedCall) => unknown): Harness {
    const lines: string[] = [];
    const progress: string[] = [];
    const codes: number[] = [];
    const { call, calls } = fakeCaller(answer);
    const command = codeCommand({
      call,
      print: (text) => lines.push(text),
      printError: (text) => progress.push(text),
      fetch,
      format: 'json',
      setExitCode: (code) => codes.push(code),
      host: HOST,
      dir,
      sleep: () => Promise.resolve(),
      now: Date.now,
    });
    return {
      lines,
      progress,
      codes,
      calls,
      run: async (argv) =>
        yargs()
          .version(false)
          .strict()
          .exitProcess(false)
          .fail((message, error) => {
            throw error ?? new Error(message);
          })
          .command(command)
          .parseAsync(argv),
    };
  }

  function graphServer(exportAnswer: (args: Record<string, unknown>) => unknown) {
    return ({ name, args }: RecordedCall): unknown => {
      if (name === 'get_project_graph') {
        return PAGES[typeof args['after'] === 'string' ? args['after'] : 'first'];
      }
      if (name === 'export_graph_code') {
        return exportAnswer(args);
      }
      throw new Error(`unexpected ${name}`);
    };
  }

  const backendArchive = (): unknown => ({
    downloadUrl: server.url('api-1.0.0.tar.gz'),
    expiresAt: '2026-12-10T00:00:00.000Z',
    filename: 'api-1.0.0.tar.gz',
    bytes: 1,
  });

  it('finds the graph on a later page, sends null language for a backend, unpacks', async () => {
    const h = harness(graphServer(backendArchive));
    const out = join(dir, 'out with spaces');
    await h.run(['code', 'pull', '--project', 'p-1', '--graph', 'g-back', '--out', out]);

    expect(h.calls.map((call) => call.name)).toEqual([
      'get_project_graph',
      'get_project_graph',
      'export_graph_code',
    ]);
    expect(h.calls[1]?.args).toMatchObject({ projectId: 'p-1', after: 'cursor-2' });
    expect(h.calls[2]?.args).toEqual({
      projectId: 'p-1',
      entityId: 'g-back',
      versionId: 'v-head',
      graphKind: 'backend',
      language: null,
    });
    expect(await readFile(join(out, 'api-1.0.0', 'src', 'index.ts'), 'utf8')).toBe('export {};\n');
    const result = JSON.parse(h.lines.join('\n')) as { out: string; roots: string[] };
    expect(result).toMatchObject({ out, roots: ['api-1.0.0'] });
    expect(h.codes).toEqual([]);
  });

  it('sends the given version and the normalized language of a connector graph', async () => {
    const h = harness(graphServer(backendArchive));
    await h.run([
      'code',
      'pull',
      '--project',
      'p-1',
      '--graph',
      'g-conn',
      '--version',
      'v-old',
      '--language',
      'swift',
      '--out',
      dir,
    ]);
    expect(h.calls.at(-1)?.args).toMatchObject({
      versionId: 'v-old',
      graphKind: 'connector',
      language: 'Swift',
    });
  });

  it('refuses a models graph without --language and a backend graph with it', async () => {
    const h = harness(graphServer(backendArchive));
    await expect(
      h.run(['code', 'pull', '--project', 'p-1', '--graph', 'g-models', '--out', dir]),
    ).rejects.toThrow(/needs --language/u);
    await expect(
      h.run(['code', 'pull', '--project', 'p-1', '--graph', 'g-back', '--language', 'Go']),
    ).rejects.toThrow(/own language/u);
    expect(h.calls.some((call) => call.name === 'export_graph_code')).toBe(false);
  });

  it('names a graph that is not on the project graph', async () => {
    const h = harness(graphServer(backendArchive));
    await expect(
      h.run(['code', 'pull', '--project', 'p-1', '--graph', 'g-none', '--out', dir]),
    ).rejects.toThrow(/g-none/u);
  });

  it('prints a refusal of the export and sets exit code 1', async () => {
    const h = harness(
      graphServer(() => ({ valid: false, errors: [{ path: 'versionId', message: 'invalid' }] })),
    );
    await h.run(['code', 'pull', '--project', 'p-1', '--graph', 'g-back', '--out', dir]);
    expect(JSON.parse(h.lines.join('\n'))).toMatchObject({ valid: false });
    expect(h.codes).toEqual([1]);
    expect(await readdir(dir)).toEqual([]);
  });

  it('keeps the archive under its filename with --archive', async () => {
    const h = harness(graphServer(backendArchive));
    const args = ['code', 'pull', '--project', 'p-1', '--graph', 'g-back', '--out', dir];
    await h.run([...args, '--archive']);
    expect(await readdir(dir)).toEqual(['api-1.0.0.tar.gz']);
    expect(JSON.parse(h.lines.join('\n'))).toMatchObject({
      archive: join(dir, 'api-1.0.0.tar.gz'),
    });
    await expect(h.run([...args, '--archive'])).rejects.toThrow(/--force/u);
    await h.run([...args, '--archive', '--force']);
  });

  it('refuses to replace an unpacked root without --force', async () => {
    const h = harness(graphServer(backendArchive));
    const args = ['code', 'pull', '--project', 'p-1', '--graph', 'g-back', '--out', dir];
    await h.run(args);
    await expect(h.run(args)).rejects.toThrow(/--force/u);
    await h.run([...args, '--force']);
  });

  it('falls back to the default project and refuses when there is none', async () => {
    const h = harness(graphServer(backendArchive));
    await expect(h.run(['code', 'pull', '--graph', 'g-back'])).rejects.toThrow(/--project/u);
  });

  describe('a project', () => {
    function transferServer(states: unknown[]) {
      let polls = 0;
      return ({ name, args }: RecordedCall): unknown => {
        if (name === 'export_project_code') {
          return { transferId: 't-1' };
        }
        if (name === 'get_project_transfer') {
          const status = states[Math.min(polls, states.length - 1)];
          polls += 1;
          return status;
        }
        throw new Error(`unexpected ${name} ${JSON.stringify(args)}`);
      };
    }

    const step = (key: string, state: string, error: string | null = null) => ({
      key,
      label: `Step ${key}`,
      state,
      note: null,
      error,
    });

    const transfer = (args: { state: string; steps: unknown[]; error?: string }) => ({
      id: 't-1',
      kind: 'export',
      state: args.state,
      steps: args.steps,
      error: args.error ?? null,
      createdAt: '2026-12-10T00:00:00.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z',
    });

    it('polls until finished, prints each step once, unpacks the monorepo', async () => {
      const h = harness(
        transferServer([
          {
            transfer: transfer({ state: 'started', steps: [step('a', 'pending')] }),
            download: null,
          },
          {
            transfer: transfer({
              state: 'running',
              steps: [step('a', 'finished'), step('b', 'running')],
            }),
            download: null,
          },
          {
            transfer: transfer({
              state: 'running',
              steps: [step('a', 'finished'), step('b', 'running')],
            }),
            download: null,
          },
          {
            transfer: transfer({
              state: 'finished',
              steps: [step('a', 'finished'), step('b', 'finished')],
            }),
            download: {
              downloadUrl: server.url('project.tar.gz'),
              expiresAt: '2026-12-10T01:00:00.000Z',
              filename: 'project.tar.gz',
            },
          },
        ]),
      );
      await h.run(['code', 'pull', '--project', 'p-1', '--out', dir]);

      expect(h.calls[0]).toEqual({
        name: 'export_project_code',
        args: { projectId: 'p-1', projectGraphVersionId: null },
      });
      expect(h.calls.filter((call) => call.name === 'get_project_transfer')).toHaveLength(4);
      expect(h.progress.filter((line) => line.startsWith('Step'))).toEqual([
        'Step a: finished',
        'Step b: finished',
      ]);
      expect(await readFile(join(dir, 'monorepo', 'README.md'), 'utf8')).toBe('# shop\n');
      expect(JSON.parse(h.lines.join('\n'))).toMatchObject({ roots: ['monorepo'] });
    });

    it('fails with the failed steps', async () => {
      const h = harness(
        transferServer([
          {
            transfer: transfer({
              state: 'finished',
              steps: [step('a', 'finished'), step('b', 'failed', 'Api does not compile')],
              error: 'A graph failed',
            }),
            download: null,
          },
        ]),
      );
      const failure = h.run([
        'code',
        'pull',
        '--project',
        'p-1',
        '--version',
        'pgv-7',
        '--out',
        dir,
      ]);
      await expect(failure).rejects.toThrow(
        /A graph failed\n {2}Step b: failed: Api does not compile/u,
      );
      expect(h.calls[0]?.args).toEqual({ projectId: 'p-1', projectGraphVersionId: 'pgv-7' });
    });

    it('refuses --language for a project', async () => {
      const h = harness(transferServer([]));
      await expect(h.run(['code', 'pull', '--project', 'p-1', '--language', 'Go'])).rejects.toThrow(
        /--language/u,
      );
    });
  });
});

import { describe, expect, it } from 'vitest';
import yargs from 'yargs';

import { buildGeneratedCommands, summaryOf } from './build';
import type { ToolEntry, ToolManifest } from './manifest';
import type { Placement } from './resource-map';

const READ: ToolEntry = {
  name: 'read_block',
  description: 'Read one block of a graph. The answer is the block as stored.',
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
      name: 'entityId',
      kind: 'string',
      required: true,
      nullable: false,
      enum: null,
      description: 'Graph ID',
    },
    {
      name: 'versionId',
      kind: 'string',
      required: true,
      nullable: false,
      enum: null,
      description: 'Version ID',
    },
    {
      name: 'graphKind',
      kind: 'enum',
      required: true,
      nullable: false,
      enum: ['BackendGraph', 'FrontendGraph'],
      description: 'The kind',
    },
    {
      name: 'tags',
      kind: 'string-array',
      required: false,
      nullable: false,
      enum: null,
      description: '',
    },
    {
      name: 'limit',
      kind: 'number',
      required: false,
      nullable: false,
      enum: null,
      description: '',
    },
  ],
  filePaths: [],
};

const LIST: ToolEntry = {
  name: 'list_projects',
  description: 'List the projects.',
  params: [],
  filePaths: [],
};

const MANIFEST: ToolManifest = { tools: [LIST, READ] };

const MAP: Record<string, Placement[]> = {
  read_block: [
    { path: ['backend', 'blocks', 'read'], fixed: { graphKind: 'BackendGraph' } },
    { path: ['frontend', 'blocks', 'read'], fixed: { graphKind: 'FrontendGraph' } },
  ],
  list_projects: [{ path: ['projects', 'list'] }],
};

interface Call {
  tool: string;
  fixed: Record<string, unknown>;
  argv: Record<string, unknown>;
}

function parser(calls: Call[], map: Record<string, Placement[]> = MAP) {
  const commands = buildGeneratedCommands({
    manifest: MANIFEST,
    map,
    run: (tool, fixed, argv) => {
      calls.push({ tool: tool.name, fixed, argv });
      return Promise.resolve();
    },
  });
  return yargs()
    .scriptName('primegraph')
    .version(false)
    .strict()
    .exitProcess(false)
    .command(commands)
    .demandCommand(1);
}

function parseWithOutput(
  args: string[],
): Promise<{ error: Error | null; output: string; calls: Call[] }> {
  const calls: Call[] = [];
  return new Promise((resolve) => {
    void parser(calls).parse(
      args,
      {},
      (error: Error | undefined, _argv: unknown, output: string) => {
        resolve({ error: error ?? null, output, calls });
      },
    );
  });
}

describe('buildGeneratedCommands', () => {
  it('mounts one top-level command per first path segment', () => {
    const commands = buildGeneratedCommands({
      manifest: MANIFEST,
      map: MAP,
      run: () => Promise.resolve(),
    });
    expect(commands.map((command) => command.command)).toEqual(['backend', 'frontend', 'projects']);
  });

  it('runs the tool with the fixed values of its placement and the parsed flags', async () => {
    const calls: Call[] = [];
    await parser(calls).parseAsync([
      'frontend',
      'blocks',
      'read',
      '--project',
      'p1',
      '--graph',
      'g1',
      '--version',
      'v1',
      '--tags',
      'a',
      'b',
      '--limit',
      '3',
    ]);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.tool).toBe('read_block');
    expect(calls[0]?.fixed).toEqual({ graphKind: 'FrontendGraph' });
    expect(calls[0]?.argv).toMatchObject({
      project: 'p1',
      graph: 'g1',
      version: 'v1',
      tags: ['a', 'b'],
      limit: 3,
    });
  });

  it('takes --input on every generated command and does not offer a fixed parameter', async () => {
    const calls: Call[] = [];
    await parser(calls).parseAsync(['projects', 'list', '--input', '{}']);
    expect(calls[0]?.argv['input']).toBe('{}');

    const fixedFlag = await parseWithOutput([
      'backend',
      'blocks',
      'read',
      '--graph-kind',
      'FrontendGraph',
    ]);
    expect(fixedFlag.error?.message).toMatch(/graph-kind/u);
    expect(fixedFlag.calls).toHaveLength(0);
  });

  it('keeps the version flag a string id, even when it looks like a number', async () => {
    const calls: Call[] = [];
    await parser(calls).parseAsync(['backend', 'blocks', 'read', '--version', '0012']);
    expect(calls[0]?.argv['version']).toBe('0012');
  });

  it('shows the tool description as the help of its command', async () => {
    const { output } = await parseWithOutput(['backend', 'blocks', 'read', '--help']);
    expect(output).toContain('Read one block of a graph. The answer is the block as stored.');
    expect(output).toContain('--version');
    expect(output).toContain('Version ID; defaults to the head version of the graph');
    expect(output).toContain('--input');
    expect(output).not.toContain('--graph-kind');
  });

  it('describes a group by its description, or as "<path> commands" without one', () => {
    const commands = buildGeneratedCommands({
      manifest: MANIFEST,
      map: MAP,
      descriptions: { backend: 'The backend graph' },
      run: () => Promise.resolve(),
    });
    expect(commands.map((command) => command.describe)).toEqual([
      'The backend graph',
      'frontend commands',
      'projects commands',
    ]);
  });

  it('demands a subcommand below a group', async () => {
    const { error, output, calls } = await parseWithOutput(['backend', 'blocks']);
    expect(error).not.toBeNull();
    expect(output).toContain('read');
    expect(calls).toHaveLength(0);
  });

  it('refuses a placement that is both a command and a group', () => {
    expect(() =>
      buildGeneratedCommands({
        manifest: MANIFEST,
        map: {
          list_projects: [{ path: ['projects'] }],
          read_block: [{ path: ['projects', 'read'] }],
        },
        run: () => Promise.resolve(),
      }),
    ).toThrow(/projects/u);
  });
});

describe('summaryOf', () => {
  it('is the first sentence of the first line', () => {
    expect(summaryOf('Read one block. The answer is the block.')).toBe('Read one block.');
    expect(summaryOf('First line\nSecond line')).toBe('First line');
    expect(summaryOf('')).toBe('');
  });
});

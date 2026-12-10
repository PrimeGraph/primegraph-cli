import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { CliError } from '../output/errors';

import { assembleArgs, parseJsonArgument } from './args';
import type { ToolEntry, ToolParam } from './manifest';

function param(name: string, overrides: Partial<ToolParam> = {}): ToolParam {
  return {
    name,
    kind: 'string',
    required: false,
    nullable: false,
    enum: null,
    description: '',
    ...overrides,
  };
}

const TOOL: ToolEntry = {
  name: 'write_block',
  description: 'Write a block.',
  params: [
    param('projectId', { required: true }),
    param('entityId', { required: true }),
    param('graphKind', { kind: 'enum', enum: ['BackendGraph', 'FrontendGraph'], required: true }),
    param('folderId', { required: true, nullable: true }),
    param('limit', { kind: 'number' }),
    param('tags', { kind: 'string-array' }),
    param('body', { kind: 'json' }),
  ],
  filePaths: [],
};

function files(entries: Record<string, string>): (path: string) => Promise<string> {
  return (path) => {
    const text = entries[path];
    return text === undefined ? Promise.reject(new Error(`ENOENT ${path}`)) : Promise.resolve(text);
  };
}

const NO_FILES = files({});

describe('assembleArgs', () => {
  it('maps flags back to parameter names and converts by kind', async () => {
    const args = await assembleArgs({
      tool: TOOL,
      flags: {
        project: 'p1',
        graph: 'g1',
        'graph-kind': 'BackendGraph',
        'folder-id': 'f1',
        limit: 5,
        tags: 'one',
        body: '{"a":1}',
      },
      fixed: {},
      defaultProject: null,
      readFile: NO_FILES,
    });

    expect(args).toEqual({
      projectId: 'p1',
      entityId: 'g1',
      graphKind: 'BackendGraph',
      folderId: 'f1',
      limit: 5,
      tags: ['one'],
      body: { a: 1 },
    });
  });

  it('reads a json flag from a JSON or a YAML file', async () => {
    const readFile = files({
      [join('dir', 'body.yaml')]: 'a: 1\nlist:\n  - x\n',
      [join('dir', 'body.json')]: '{"b":2}',
    });
    const base = { project: 'p', graph: 'g', 'graph-kind': 'FrontendGraph' };

    const fromYaml = await assembleArgs({
      tool: TOOL,
      flags: { ...base, body: `@${join('dir', 'body.yaml')}` },
      fixed: {},
      defaultProject: null,
      readFile,
    });
    const fromJson = await assembleArgs({
      tool: TOOL,
      flags: { ...base, body: `@${join('dir', 'body.json')}` },
      fixed: {},
      defaultProject: null,
      readFile,
    });

    expect(fromYaml['body']).toEqual({ a: 1, list: ['x'] });
    expect(fromJson['body']).toEqual({ b: 2 });
  });

  it('takes --input as the base object and lets explicit flags override it', async () => {
    const args = await assembleArgs({
      tool: TOOL,
      flags: {
        input: '{"projectId":"p0","entityId":"g0","graphKind":"BackendGraph"}',
        graph: 'g1',
      },
      fixed: {},
      defaultProject: null,
      readFile: NO_FILES,
    });

    expect(args).toEqual({
      projectId: 'p0',
      entityId: 'g1',
      graphKind: 'BackendGraph',
      folderId: null,
    });
  });

  it('sets a fixed parameter whatever the flags say', async () => {
    const args = await assembleArgs({
      tool: TOOL,
      flags: { project: 'p', graph: 'g', 'graph-kind': 'FrontendGraph' },
      fixed: { graphKind: 'BackendGraph' },
      defaultProject: null,
      readFile: NO_FILES,
    });

    expect(args['graphKind']).toBe('BackendGraph');
  });

  it('falls back to the default project only when none is given', async () => {
    const flags = { graph: 'g', 'graph-kind': 'BackendGraph' };
    const fallback = await assembleArgs({
      tool: TOOL,
      flags,
      fixed: {},
      defaultProject: 'stored',
      readFile: NO_FILES,
    });
    const explicit = await assembleArgs({
      tool: TOOL,
      flags: { ...flags, project: 'given' },
      fixed: {},
      defaultProject: 'stored',
      readFile: NO_FILES,
    });

    expect(fallback['projectId']).toBe('stored');
    expect(explicit['projectId']).toBe('given');
  });

  it('sends null for a required nullable flag and leaves an optional one out', async () => {
    const args = await assembleArgs({
      tool: TOOL,
      flags: { project: 'p', graph: 'g', 'graph-kind': 'BackendGraph' },
      fixed: {},
      defaultProject: null,
      readFile: NO_FILES,
    });

    expect(args['folderId']).toBeNull();
    expect('limit' in args).toBe(false);
    expect('body' in args).toBe(false);
  });

  it('refuses a missing required flag by its name', async () => {
    await expect(
      assembleArgs({
        tool: TOOL,
        flags: { project: 'p', 'graph-kind': 'BackendGraph' },
        fixed: {},
        defaultProject: null,
        readFile: NO_FILES,
      }),
    ).rejects.toThrow(new CliError('Missing required flag --graph'));
  });

  it('refuses JSON that does not parse and a number that is not one', async () => {
    const base = { project: 'p', graph: 'g', 'graph-kind': 'BackendGraph' };
    await expect(
      assembleArgs({
        tool: TOOL,
        flags: { ...base, body: '{oops' },
        fixed: {},
        defaultProject: null,
        readFile: NO_FILES,
      }),
    ).rejects.toThrow(CliError);
    await expect(
      assembleArgs({
        tool: TOOL,
        flags: { ...base, limit: Number.NaN },
        fixed: {},
        defaultProject: null,
        readFile: NO_FILES,
      }),
    ).rejects.toThrow(/--limit/u);
  });
});

describe('parseJsonArgument', () => {
  it('reports a file it cannot read as a CliError', async () => {
    await expect(parseJsonArgument({ text: '@missing.json', readFile: NO_FILES })).rejects.toThrow(
      CliError,
    );
  });

  it('refuses a bare @', async () => {
    await expect(parseJsonArgument({ text: '@', readFile: NO_FILES })).rejects.toThrow(CliError);
  });
});

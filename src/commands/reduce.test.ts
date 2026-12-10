import { describe, expect, it } from 'vitest';

import { reduceToolList } from './reduce';

const MARKER = 'A file reference, as the tool description says.';

function tool(name: string, inputSchema: Record<string, unknown>): Record<string, unknown> {
  return { name, description: `The ${name} tool.`, inputSchema, execution: {} };
}

describe('reduceToolList', () => {
  it('classifies parameters by their schema', () => {
    const manifest = reduceToolList({
      tools: [
        tool('t', {
          type: 'object',
          properties: {
            projectId: { type: 'string', description: 'Project ID' },
            count: { type: 'integer' },
            ratio: { type: 'number' },
            dry: { type: 'boolean' },
            kind: { type: 'string', enum: ['a', 'b'] },
            sort: { description: 'Order', $ref: '#/$defs/__schema0' },
            mode: { type: 'string', const: 'only' },
            tags: { type: 'array', items: { $ref: '#/$defs/__schema1' } },
            ids: { type: 'array', items: { type: 'string' } },
            nodes: { type: 'array', items: { type: 'object', properties: {} } },
            body: { type: 'object', properties: {} },
            either: { oneOf: [{ type: 'string' }, { type: 'number' }] },
          },
          required: ['projectId', 'kind'],
          $defs: {
            __schema0: { type: 'string', enum: ['newest', 'name'] },
            __schema1: { type: 'string' },
          },
        }),
      ],
    });

    const params = manifest.tools[0]?.params ?? [];
    expect(params.map((p) => [p.name, p.kind, p.required])).toEqual([
      ['projectId', 'string', true],
      ['count', 'number', false],
      ['ratio', 'number', false],
      ['dry', 'boolean', false],
      ['kind', 'enum', true],
      ['sort', 'enum', false],
      ['mode', 'enum', false],
      ['tags', 'string-array', false],
      ['ids', 'string-array', false],
      ['nodes', 'json', false],
      ['body', 'json', false],
      ['either', 'json', false],
    ]);
    expect(params.find((p) => p.name === 'kind')?.enum).toEqual(['a', 'b']);
    expect(params.find((p) => p.name === 'sort')?.enum).toEqual(['newest', 'name']);
    expect(params.find((p) => p.name === 'sort')?.description).toBe('Order');
    expect(params.find((p) => p.name === 'mode')?.enum).toEqual(['only']);
    expect(params.find((p) => p.name === 'count')?.enum).toBeNull();
    expect(params.every((p) => !p.nullable)).toBe(true);
  });

  it('reads anyOf with null as the nullable inner schema', () => {
    const manifest = reduceToolList({
      tools: [
        tool('t', {
          type: 'object',
          properties: {
            folderId: {
              anyOf: [{ $ref: '#/$defs/__schema0' }, { type: 'null' }],
              description: 'Folder',
            },
            pick: { anyOf: [{ type: 'string', enum: ['x'] }, { type: 'null' }] },
            either: { anyOf: [{ type: 'string' }, { type: 'object' }] },
          },
          required: ['folderId'],
          $defs: { __schema0: { type: 'string' } },
        }),
      ],
    });

    expect(manifest.tools[0]?.params).toEqual([
      {
        name: 'folderId',
        kind: 'string',
        required: true,
        nullable: true,
        enum: null,
        description: 'Folder',
      },
      { name: 'pick', kind: 'enum', required: false, nullable: true, enum: ['x'], description: '' },
      {
        name: 'either',
        kind: 'json',
        required: false,
        nullable: false,
        enum: null,
        description: '',
      },
    ]);
  });

  it('finds file parameters at any depth, through refs, branches and arrays', () => {
    const manifest = reduceToolList({
      tools: [
        tool('files', {
          type: 'object',
          properties: {
            file: { type: 'string', description: `The document. ${MARKER}` },
            logo: { anyOf: [{ $ref: '#/$defs/__schema0' }, { type: 'null' }] },
            screenshots: { type: 'array', items: { $ref: '#/$defs/__schema0' } },
            tree: { $ref: '#/$defs/Tree' },
          },
          $defs: {
            __schema0: {
              oneOf: [
                { type: 'object', properties: { assetId: { type: 'string' } } },
                { type: 'object', properties: { file: { $ref: '#/$defs/__schema1' } } },
              ],
            },
            __schema1: { type: 'string', description: `The image. ${MARKER}` },
            Tree: {
              type: 'object',
              properties: { children: { type: 'array', items: { $ref: '#/$defs/Tree' } } },
            },
          },
        }),
        tool('plain', { type: 'object', properties: { name: { type: 'string' } } }),
      ],
    });

    expect(manifest.tools.find((t) => t.name === 'files')?.filePaths).toEqual([
      '/file',
      '/logo/file',
      '/screenshots/*/file',
    ]);
    expect(manifest.tools.find((t) => t.name === 'plain')?.filePaths).toEqual([]);
  });

  it('sorts the tools by name and keeps descriptions verbatim', () => {
    const manifest = reduceToolList({
      tools: [
        { name: 'zeta', description: 'Line one.\nLine two.', inputSchema: { type: 'object' } },
        { name: 'alpha', description: 'A.', inputSchema: { type: 'object', properties: {} } },
      ],
    });

    expect(manifest.tools.map((t) => t.name)).toEqual(['alpha', 'zeta']);
    expect(manifest.tools[1]).toEqual({
      name: 'zeta',
      description: 'Line one.\nLine two.',
      params: [],
      filePaths: [],
    });
  });

  it('refuses a list entry that is not a tool', () => {
    expect(() => reduceToolList({ tools: [{ description: 'no name' }] })).toThrow(/name/u);
  });
});

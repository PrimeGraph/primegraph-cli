import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { parseSyncArgs, syncTools, syncToolsFromHost } from './sync-tools';
import { CliError } from '../src/output/errors';

const dirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'sync tools ä-'));
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of dirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

describe('syncTools', () => {
  it('writes the reduced manifest of a rendered list, sorted by name, with 2-space JSON', async () => {
    const dir = await tempDir();
    const from = join(dir, 'tool-list.json');
    const out = join(dir, 'generated', 'tools.json');
    await writeFile(
      from,
      JSON.stringify({
        tools: [
          { name: 'zeta', description: 'Z.', inputSchema: { type: 'object', properties: {} } },
          {
            name: 'alpha',
            description: 'A.',
            inputSchema: { type: 'object', properties: { n: { type: 'integer' } } },
          },
        ],
      }),
    );

    const manifest = await syncTools({ from, out });
    const written = await readFile(out, 'utf8');

    expect(manifest.tools.map((tool) => tool.name)).toEqual(['alpha', 'zeta']);
    expect(written).toBe(`${JSON.stringify(manifest, null, 2)}\n`);
    expect(JSON.parse(written)).toEqual(manifest);
  });

  it('refuses a file that is not a tool list', async () => {
    const dir = await tempDir();
    const from = join(dir, 'other.json');
    await writeFile(from, '{"items":[]}');

    await expect(syncTools({ from, out: join(dir, 'tools.json') })).rejects.toThrow(CliError);
  });
});

describe('parseSyncArgs', () => {
  it('takes --from with a path', () => {
    expect(parseSyncArgs(['--from', 'list.json'])).toEqual({ from: 'list.json', host: false });
  });

  it('takes --host', () => {
    expect(parseSyncArgs(['--host'])).toEqual({ from: null, host: true });
  });

  it('demands exactly one source', () => {
    expect(() => parseSyncArgs([])).toThrow(CliError);
    expect(() => parseSyncArgs(['--from', 'a.json', '--host'])).toThrow(CliError);
  });
});

describe('syncToolsFromHost', () => {
  it('reduces the tools the server lists and writes them', async () => {
    const dir = await tempDir();
    const out = join(dir, 'tools.json');
    const manifest = await syncToolsFromHost({
      listTools: () =>
        Promise.resolve({
          tools: [{ name: 'live', description: 'L.', inputSchema: { type: 'object' } }],
        }),
      out,
    });
    expect(manifest.tools.map((tool) => tool.name)).toEqual(['live']);
    expect(JSON.parse(await readFile(out, 'utf8'))).toEqual(manifest);
  });
});

import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { create, WriteEntry } from 'tar';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { unpackArchive } from './unpack';
import { CliError } from '../output/errors';

interface EntrySpec {
  path: string;
  type?: 'File' | 'Directory' | 'SymbolicLink' | 'Link';
  body?: string;
  linkpath?: string;
}

describe('unpackArchive', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'primegraph cli é-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function archiveOf(specs: EntrySpec[]): Promise<string> {
    const entries = specs.map(
      (spec) =>
        new WriteEntry(
          { path: spec.path, type: spec.type ?? 'File', linkpath: spec.linkpath },
          spec.body ?? '',
        ),
    );
    const stream = create({ gzip: true, preservePaths: true }, entries);
    const file = join(dir, 'archive.tar.gz');
    await writeFile(file, new Uint8Array(await new Response(stream).arrayBuffer()));
    return file;
  }

  const packageEntries: EntrySpec[] = [
    { path: 'pkg-1.0.0/', type: 'Directory' },
    { path: 'pkg-1.0.0/package.json', body: '{"name":"pkg"}' },
    { path: 'pkg-1.0.0/src/index.ts', body: 'export {};\n' },
  ];

  it('lands a normal archive under out with its root folder, creating out', async () => {
    const archive = await archiveOf(packageEntries);
    const out = join(dir, 'out with spaces', 'ünïcode');
    const result = await unpackArchive({ archive, out, force: false });
    expect(result).toEqual({ roots: ['pkg-1.0.0'] });
    expect(await readFile(join(out, 'pkg-1.0.0', 'src', 'index.ts'), 'utf8')).toBe('export {};\n');
    expect(await readFile(join(out, 'pkg-1.0.0', 'package.json'), 'utf8')).toBe('{"name":"pkg"}');
  });

  it('reports every distinct root', async () => {
    const archive = await archiveOf([
      { path: 'a/one.txt', body: '1' },
      { path: './b/two.txt', body: '2' },
      { path: 'a/three.txt', body: '3' },
    ]);
    const out = join(dir, 'out');
    expect(await unpackArchive({ archive, out, force: false })).toEqual({ roots: ['a', 'b'] });
  });

  const malicious: [string, EntrySpec][] = [
    ['a parent segment', { path: '../evil', body: 'x' }],
    ['a nested parent segment', { path: 'pkg/../../evil', body: 'x' }],
    ['an absolute path', { path: '/abs/evil', body: 'x' }],
    ['a symbolic link', { path: 'pkg/link', type: 'SymbolicLink', linkpath: '/etc' }],
    ['a hard link', { path: 'pkg/hard', type: 'Link', linkpath: 'pkg/file.txt' }],
  ];

  it.each(malicious)('refuses %s and writes nothing', async (_name, spec) => {
    const archive = await archiveOf([
      { path: 'pkg/file.txt', body: 'safe' },
      spec,
      { path: 'pkg/last.txt', body: 'last' },
    ]);
    const out = join(dir, 'out');
    const result = unpackArchive({ archive, out, force: false });
    await expect(result).rejects.toBeInstanceOf(CliError);
    await expect(result).rejects.toThrow(spec.path);
    expect(await readdir(dir)).toEqual(['archive.tar.gz']);
  });

  it('refuses an existing root without force and writes nothing', async () => {
    const archive = await archiveOf(packageEntries);
    const out = join(dir, 'out');
    await mkdir(join(out, 'pkg-1.0.0'), { recursive: true });
    await writeFile(join(out, 'pkg-1.0.0', 'old.txt'), 'old');
    const result = unpackArchive({ archive, out, force: false });
    await expect(result).rejects.toBeInstanceOf(CliError);
    await expect(result).rejects.toThrow('pkg-1.0.0');
    expect(await readdir(join(out, 'pkg-1.0.0'))).toEqual(['old.txt']);
  });

  it('replaces an existing root with force', async () => {
    const archive = await archiveOf(packageEntries);
    const out = join(dir, 'out');
    await mkdir(join(out, 'pkg-1.0.0'), { recursive: true });
    await writeFile(join(out, 'pkg-1.0.0', 'old.txt'), 'old');
    await writeFile(join(out, 'sibling.txt'), 'kept');
    await unpackArchive({ archive, out, force: true });
    expect((await readdir(join(out, 'pkg-1.0.0'))).sort()).toEqual(['package.json', 'src']);
    expect(await readFile(join(out, 'sibling.txt'), 'utf8')).toBe('kept');
  });
});

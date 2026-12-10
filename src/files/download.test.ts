import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CliError } from '../output/errors';
import { downloadTo } from './download';

function fetchAnswering(response: Response): typeof fetch {
  return () => Promise.resolve(response);
}

describe('downloadTo', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'primegraph cli é-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('writes the body to the file in a directory it creates', async () => {
    const file = join(dir, 'nested dir', 'code.tar.gz');
    const result = await downloadTo({
      url: 'https://storage.example/code',
      file,
      fetch: fetchAnswering(new Response('archive bytes')),
    });
    expect(result).toEqual({ bytes: 13 });
    expect(await readFile(file, 'utf8')).toBe('archive bytes');
    expect(await readdir(join(dir, 'nested dir'))).toEqual(['code.tar.gz']);
  });

  it('leaves nothing behind on an expired link', async () => {
    const file = join(dir, 'code.tar.gz');
    const result = downloadTo({
      url: 'https://storage.example/code',
      file,
      fetch: fetchAnswering(new Response('denied', { status: 403 })),
    });
    await expect(result).rejects.toBeInstanceOf(CliError);
    await expect(result).rejects.toThrow(/expired/u);
    expect(await readdir(dir)).toEqual([]);
  });

  it('leaves nothing behind on another non-2xx answer', async () => {
    const file = join(dir, 'code.tar.gz');
    const result = downloadTo({
      url: 'https://storage.example/code',
      file,
      fetch: fetchAnswering(new Response('oops', { status: 500 })),
    });
    await expect(result).rejects.toThrow(/500/u);
    expect(await readdir(dir)).toEqual([]);
  });

  it('leaves nothing behind when the stream breaks', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('half of it'));
        controller.error(new Error('connection reset'));
      },
    });
    const file = join(dir, 'code.tar.gz');
    const result = downloadTo({
      url: 'https://storage.example/code',
      file,
      fetch: fetchAnswering(new Response(body)),
    });
    await expect(result).rejects.toBeInstanceOf(CliError);
    await expect(result).rejects.toThrow(/connection reset/u);
    expect(await readdir(dir)).toEqual([]);
  });

  it('turns a network failure into a CliError', async () => {
    const result = downloadTo({
      url: 'https://storage.example/code',
      file: join(dir, 'code.tar.gz'),
      fetch: () => Promise.reject(new TypeError('fetch failed')),
    });
    await expect(result).rejects.toBeInstanceOf(CliError);
    expect(await readdir(dir)).toEqual([]);
  });
});

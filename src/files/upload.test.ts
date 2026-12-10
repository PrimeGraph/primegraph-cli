import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CliError } from '../output/errors';
import { mimeTypeOf, stageFile } from './upload';

interface Captured {
  url: string;
  method: string | undefined;
  headers: Record<string, string>;
  body: string;
}

const grant = {
  fileRef: 'staged/abc/logo.png',
  fileName: 'logo.png',
  uploadUrl: 'https://storage.example/upload?sig=1',
  method: 'PUT',
  headers: { 'Content-Type': 'image/png' },
  uploadExpiresAt: '2026-12-10T12:00:00.000Z',
  readableForSeconds: 3600,
};

describe('stageFile', () => {
  let dir: string;
  let file: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'primegraph cli é-'));
    file = join(dir, 'logo.png');
    await writeFile(file, 'png bytes');
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  function recordingFetch(captured: Captured[], status = 200): typeof fetch {
    return async (input, init) => {
      const body = init?.body;
      const text = body instanceof Uint8Array ? new TextDecoder().decode(body) : String(body);
      captured.push({
        url: String(input),
        method: init?.method,
        headers: Object.fromEntries(new Headers(init?.headers).entries()),
        body: text,
      });
      return new Response(null, { status });
    };
  }

  it('asks for an upload and PUTs the bytes with exactly the returned headers', async () => {
    const calls: [string, Record<string, unknown>][] = [];
    const puts: Captured[] = [];
    const fileRef = await stageFile({
      path: file,
      call: (name, args) => {
        calls.push([name, args]);
        return Promise.resolve(grant);
      },
      fetch: recordingFetch(puts),
    });
    expect(fileRef).toBe('staged/abc/logo.png');
    expect(calls).toEqual([
      ['request_file_upload', { fileName: 'logo.png', mimeType: 'image/png', size: 9 }],
    ]);
    expect(puts).toEqual([
      {
        url: grant.uploadUrl,
        method: 'PUT',
        headers: { 'content-type': 'image/png' },
        body: 'png bytes',
      },
    ]);
  });

  it('carries the messages of a refusal', async () => {
    const puts: Captured[] = [];
    const result = stageFile({
      path: file,
      call: () =>
        Promise.resolve({
          valid: false,
          errorCount: 1,
          errors: [{ path: 'size', message: 'The file is too large' }],
        }),
      fetch: recordingFetch(puts),
    });
    await expect(result).rejects.toBeInstanceOf(CliError);
    await expect(result).rejects.toThrow(/too large/u);
    expect(puts).toEqual([]);
  });

  it('fails with the status of a refused PUT', async () => {
    const result = stageFile({
      path: file,
      call: () => Promise.resolve(grant),
      fetch: recordingFetch([], 403),
    });
    await expect(result).rejects.toBeInstanceOf(CliError);
    await expect(result).rejects.toThrow(/403/u);
  });

  it('fails when the path is missing or a directory', async () => {
    const call = (): Promise<unknown> => Promise.resolve(grant);
    await expect(stageFile({ path: join(dir, 'none.png'), call })).rejects.toBeInstanceOf(CliError);
    await expect(stageFile({ path: dir, call })).rejects.toThrow(/not a file/u);
  });

  it('fails on an answer without an upload grant', async () => {
    const result = stageFile({ path: file, call: () => Promise.resolve({}) });
    await expect(result).rejects.toBeInstanceOf(CliError);
  });
});

describe('mimeTypeOf', () => {
  it.each([
    ['logo.PNG', 'image/png'],
    ['photo.jpeg', 'image/jpeg'],
    ['photo.jpg', 'image/jpeg'],
    ['icon.svg', 'image/svg+xml'],
    ['graph.yml', 'application/yaml'],
    ['code.tgz', 'application/gzip'],
    ['code.tar.gz', 'application/gzip'],
    ['font.woff2', 'font/woff2'],
    ['README', 'application/octet-stream'],
    ['blob.xyz', 'application/octet-stream'],
  ])('%s is %s', (name, type) => {
    expect(mimeTypeOf(name)).toBe(type);
  });
});

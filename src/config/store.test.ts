import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readJson, writeJsonPrivate } from './store';

describe('store', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'primegraph cli é-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('reads null where there is no file', async () => {
    expect(await readJson(join(dir, 'none.json'))).toBeNull();
  });

  it('round-trips a value through a directory it creates', async () => {
    const file = join(dir, 'nested', 'value.json');
    await writeJsonPrivate(file, { a: [1, 'é'] });
    expect(await readJson(file)).toEqual({ a: [1, 'é'] });
  });

  it.skipIf(process.platform === 'win32')('writes a file only the owner reads', async () => {
    const file = join(dir, 'secret.json');
    await writeJsonPrivate(file, {});
    expect((await stat(file)).mode & 0o777).toBe(0o600);
  });

  it('names a file that is not JSON', async () => {
    const file = join(dir, 'broken.json');
    await writeFile(file, '{');
    await expect(readJson(file)).rejects.toThrow(/not valid JSON/u);
  });
});

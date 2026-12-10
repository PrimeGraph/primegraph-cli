import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getDefaultProject, setDefaultProject } from './settings';

describe('default project', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'primegraph-cli-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('is absent until it is set', async () => {
    expect(await getDefaultProject('https://a', dir)).toBeNull();
  });

  it('is kept per server', async () => {
    await setDefaultProject({ host: 'https://a', project: 'p1', dir });
    await setDefaultProject({ host: 'https://b', project: 'p2', dir });
    expect(await getDefaultProject('https://a', dir)).toBe('p1');
    expect(await getDefaultProject('https://b', dir)).toBe('p2');
  });

  it('is removed by null', async () => {
    await setDefaultProject({ host: 'https://a', project: 'p1', dir });
    await setDefaultProject({ host: 'https://a', project: null, dir });
    expect(await getDefaultProject('https://a', dir)).toBeNull();
  });
});

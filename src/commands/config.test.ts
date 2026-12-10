import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import yargs from 'yargs';

import { configCommand } from './config';

describe('config', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'primegraph config ж-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  function harness(): { lines: string[]; run: (argv: string[]) => Promise<unknown> } {
    const lines: string[] = [];
    const command = configCommand({
      print: (text) => lines.push(text),
      format: 'json',
      host: 'https://mcp.example.test',
      dir,
    });
    return {
      lines,
      run: async (argv) =>
        yargs()
          .strict()
          .exitProcess(false)
          .fail((message, error) => {
            throw error ?? new Error(message);
          })
          .command(command)
          .parseAsync(argv),
    };
  }

  it('sets, shows and unsets the default project of the host', async () => {
    const { lines, run } = harness();
    await run(['config', 'get']);
    await run(['config', 'set', 'project', 'p-1']);
    await run(['config', 'get']);
    await run(['config', 'unset', 'project']);
    await run(['config', 'get']);
    const shown = [lines[0], lines[2], lines[4]].map((line) => JSON.parse(line ?? '') as unknown);
    expect(shown).toEqual([
      { host: 'https://mcp.example.test', project: null },
      { host: 'https://mcp.example.test', project: 'p-1' },
      { host: 'https://mcp.example.test', project: null },
    ]);
  });

  it('refuses a key it does not know', async () => {
    const { run } = harness();
    await expect(run(['config', 'set', 'graph', 'g-1'])).rejects.toThrow(/project/u);
  });
});

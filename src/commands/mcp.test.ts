import { describe, expect, it } from 'vitest';
import yargs from 'yargs';

import type { ToolManifest } from './manifest';
import { mcpCommand } from './mcp';
import type { OutputFormat } from '../output/render';

const MANIFEST: ToolManifest = {
  tools: [
    { name: 'get_profile', description: 'Read the profile. More text.', params: [], filePaths: [] },
    { name: 'list_projects', description: 'List the projects.\nMore.', params: [], filePaths: [] },
  ],
};

interface Harness {
  lines: string[];
  calls: { name: string; args: Record<string, unknown> }[];
  exitCodes: number[];
  run: (argv: string[]) => Promise<unknown>;
}

function harness(format: OutputFormat = 'json'): Harness {
  const lines: string[] = [];
  const calls: Harness['calls'] = [];
  const exitCodes: number[] = [];
  const call = Object.assign(
    (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      return Promise.resolve(
        name === 'refused'
          ? { valid: false, errors: [{ path: 'x', message: 'no' }] }
          : { ok: true, name },
      );
    },
    {
      listTools: () =>
        Promise.resolve({ tools: [{ name: 'new_tool', description: 'Fresh. Second.' }] }),
    },
  );
  const command = mcpCommand({
    call,
    print: (text) => lines.push(text),
    format,
    setExitCode: (code) => exitCodes.push(code),
    manifest: MANIFEST,
    readFile: (path) =>
      path === 'args.yaml' ? Promise.resolve('a: 1\n') : Promise.reject(new Error('ENOENT')),
  });
  return {
    lines,
    calls,
    exitCodes,
    run: (argv) =>
      yargs().version(false).strict().exitProcess(false).command(command).parseAsync(argv),
  };
}

describe('mcp tools', () => {
  it('lists the manifest tools with their one-line summary', async () => {
    const { lines, run } = harness('yaml');
    await run(['mcp', 'tools']);
    expect(lines.join('\n')).toBe(
      'get_profile    Read the profile.\nlist_projects  List the projects.',
    );
  });

  it('asks the server with --live', async () => {
    const { lines, run } = harness('json');
    await run(['mcp', 'tools', '--live']);
    expect(JSON.parse(lines.join('\n'))).toEqual([{ name: 'new_tool', description: 'Fresh.' }]);
  });
});

describe('mcp call', () => {
  it('calls any tool by name with the given object and prints the answer', async () => {
    const { lines, calls, run } = harness('json');
    await run(['mcp', 'call', 'not_in_manifest', '--input', '{"x":"y"}']);
    expect(calls).toEqual([{ name: 'not_in_manifest', args: { x: 'y' } }]);
    expect(JSON.parse(lines.join('\n'))).toEqual({ ok: true, name: 'not_in_manifest' });
  });

  it('reads the object from a YAML file and defaults to an empty object', async () => {
    const { calls, run } = harness();
    await run(['mcp', 'call', 'a_tool', '--input', '@args.yaml']);
    await run(['mcp', 'call', 'b_tool']);
    expect(calls).toEqual([
      { name: 'a_tool', args: { a: 1 } },
      { name: 'b_tool', args: {} },
    ]);
  });

  it('prints a refusal of the product and sets exit code 1', async () => {
    const { lines, exitCodes, run } = harness('json');
    await run(['mcp', 'call', 'refused']);
    expect(JSON.parse(lines.join('\n'))).toMatchObject({ valid: false });
    expect(exitCodes).toEqual([1]);
  });

  it('refuses an input that is not an object', async () => {
    const { calls, run } = harness();
    await expect(run(['mcp', 'call', 'a_tool', '--input', '[1]'])).rejects.toThrow(/object/u);
    expect(calls).toHaveLength(0);
  });
});

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import type { ToolManifest } from '../src/commands/manifest';
import { reduceToolList } from '../src/commands/reduce';
import { resolveHost } from '../src/config/host';
import { createToolCaller } from '../src/mcp/client';
import { CliError } from '../src/output/errors';

export const MANIFEST_FILE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'src',
  'commands',
  'generated',
  'tools.json',
);

export interface SyncArgs {
  from: string | null;
  host: boolean;
}

export function parseSyncArgs(argv: string[]): SyncArgs {
  const { values } = parseArgs({
    args: argv,
    options: { from: { type: 'string' }, host: { type: 'boolean' } },
    strict: true,
  });
  const from = values.from ?? null;
  const host = values.host === true;
  if ((from === null) === !host) {
    throw new CliError('Usage: sync-tools --from <tool-list.json> | --host');
  }
  return { from, host };
}

function toolListOf(value: unknown, source: string): { tools: unknown[] } {
  const tools = (value as { tools?: unknown } | null)?.tools;
  if (!Array.isArray(tools)) {
    throw new CliError(`${source} is not a rendered tool list: it has no "tools" array`);
  }
  return { tools };
}

/** Reduces a rendered `tools/list` file to the manifest and writes it to `out`. */
export async function syncTools(args: { from: string; out: string }): Promise<ToolManifest> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(args.from, 'utf8'));
  } catch (error) {
    throw new CliError(`Cannot read ${args.from}: ${error instanceof Error ? error.message : ''}`);
  }

  return writeManifest({ list: toolListOf(parsed, args.from), out: args.out });
}

async function writeManifest(args: {
  list: { tools: unknown[] };
  out: string;
}): Promise<ToolManifest> {
  const manifest = reduceToolList(args.list);
  await mkdir(dirname(args.out), { recursive: true });
  await writeFile(args.out, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return manifest;
}

/** Reduces the live `tools/list` of a server, read with the stored session, and writes it. */
export async function syncToolsFromHost(args: {
  listTools: () => Promise<{ tools: unknown[] }>;
  out: string;
}): Promise<ToolManifest> {
  return writeManifest({ list: await args.listTools(), out: args.out });
}

async function manifestFromHost(): Promise<ToolManifest> {
  const caller = createToolCaller({ host: resolveHost(process.env) });
  try {
    return await syncToolsFromHost({ listTools: () => caller.listTools(), out: MANIFEST_FILE });
  } finally {
    await caller.close();
  }
}

async function main(argv: string[]): Promise<void> {
  const args = parseSyncArgs(argv);
  const manifest =
    args.from === null
      ? await manifestFromHost()
      : await syncTools({ from: args.from, out: MANIFEST_FILE });
  process.stdout.write(`${manifest.tools.length} tools written to ${MANIFEST_FILE}\n`);
}

const entry = process.argv[1];
if (entry !== undefined && pathToFileURL(resolve(entry)).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = error instanceof CliError ? error.exitCode : 1;
  });
}

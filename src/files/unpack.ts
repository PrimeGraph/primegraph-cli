import { lstat, mkdir, rm } from 'node:fs/promises';
import { isAbsolute, join, posix, relative, resolve, win32 } from 'node:path';
import { extract, list } from 'tar';

import { CliError } from '../output/errors';

interface ListedEntry {
  path: string;
  type: string;
}

const EXTRACTABLE_TYPES = new Set(['File', 'Directory']);

async function listEntries(archive: string): Promise<ListedEntry[]> {
  const listed: ListedEntry[] = [];
  try {
    await list({
      file: archive,
      onEntry: (entry) => {
        listed.push({ path: entry.path, type: entry.type });
      },
    });
  } catch (error) {
    throw new CliError(`Cannot read the archive ${archive}: ${messageOf(error)}`);
  }
  return listed;
}

function segmentsOf(entryPath: string): string[] {
  return entryPath.split(/[\\/]/u).filter((segment) => segment !== '' && segment !== '.');
}

function isAbsoluteEntry(entryPath: string): boolean {
  return posix.isAbsolute(entryPath) || win32.isAbsolute(entryPath) || /^[a-z]:/iu.test(entryPath);
}

function escapesOut(out: string, entryPath: string): boolean {
  const target = relative(out, resolve(out, entryPath));
  return isAbsolute(target) || target.split(/[\\/]/u)[0] === '..';
}

function refusalOf(out: string, entry: ListedEntry): string | null {
  if (!EXTRACTABLE_TYPES.has(entry.type)) {
    return `is a ${entry.type}, only files and folders are unpacked`;
  }
  if (isAbsoluteEntry(entry.path)) {
    return 'has an absolute path';
  }
  if (segmentsOf(entry.path).includes('..') || escapesOut(out, entry.path)) {
    return 'would land outside the output folder';
  }
  return null;
}

function checkEntries(out: string, entries: ListedEntry[]): void {
  for (const entry of entries) {
    const refusal = refusalOf(out, entry);
    if (refusal !== null) {
      throw new CliError(`The archive entry "${entry.path}" ${refusal}; nothing was unpacked.`);
    }
  }
}

function rootsOf(entries: ListedEntry[]): string[] {
  const roots = new Set<string>();
  for (const entry of entries) {
    const first = segmentsOf(entry.path)[0];
    if (first !== undefined) {
      roots.add(first);
    }
  }
  return [...roots];
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch {
    return false;
  }
}

async function existingRoots(out: string, roots: string[]): Promise<string[]> {
  const found: string[] = [];
  for (const root of roots) {
    if (await exists(join(out, root))) {
      found.push(root);
    }
  }
  return found;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Unpacks a `.tar.gz` into `out` the way `tar -xzf` would, after checking every entry first so
 * that a refused archive writes nothing.
 */
export async function unpackArchive(args: {
  archive: string;
  out: string;
  force: boolean;
}): Promise<{ roots: string[] }> {
  const out = resolve(args.out);
  const entries = await listEntries(args.archive);
  checkEntries(out, entries);
  const roots = rootsOf(entries);
  const existing = await existingRoots(out, roots);
  if (existing.length > 0 && !args.force) {
    const names = existing.map((root) => join(out, root)).join(', ');
    throw new CliError(`${names} already exists; pass --force to replace it.`);
  }
  await mkdir(out, { recursive: true });
  for (const root of existing) {
    await rm(join(out, root), { recursive: true, force: true });
  }
  try {
    await extract({ file: args.archive, cwd: out, strict: true });
  } catch (error) {
    throw new CliError(`Cannot unpack the archive ${args.archive}: ${messageOf(error)}`);
  }
  return { roots };
}

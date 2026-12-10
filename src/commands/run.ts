import { readFile as readFileFromDisk, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { assembleArgs, INPUT_FLAG, parseInputObject } from './args';
import { OUT_FLAG } from './build';
import { flagNameOf } from './flags';
import { defaultsToHeadVersion, findGraphNode } from './graph-lookup';
import type { ToolEntry } from './manifest';
import { getDefaultProject } from '../config/settings';
import { downloadTo } from '../files/download';
import { stageFile } from '../files/upload';
import type { ToolCaller } from '../mcp/client';
import { CliError } from '../output/errors';
import { render, type OutputFormat } from '../output/render';

export interface AnswerPrinter {
  print: (text: string) => void;
  format: OutputFormat;
  /** Sets the exit code of the process without ending it. */
  setExitCode: (code: number) => void;
}

export interface RunDeps extends AnswerPrinter {
  call: ToolCaller;
  fetch: typeof fetch;
  host: string;
  /** The config directory that holds the default project. */
  dir: string;
  readFile?: (path: string) => Promise<string>;
}

export interface Download {
  url: string;
  filename: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A refusal of the product: `{ valid: false, errors }`. */
export function isRefusal(answer: unknown): boolean {
  return isRecord(answer) && answer['valid'] === false;
}

/** Prints an answer; a refusal of the product also makes the process exit with 1. */
export function printAnswer(answer: unknown, printer: AnswerPrinter): void {
  printer.print(render(answer, printer.format));
  if (isRefusal(answer)) {
    printer.setExitCode(1);
  }
}

function downloadIn(value: unknown): Download | null {
  if (!isRecord(value) || typeof value['downloadUrl'] !== 'string') {
    return null;
  }
  const filename = typeof value['filename'] === 'string' ? value['filename'] : 'download';
  return { url: value['downloadUrl'], filename };
}

/** The download link of an answer, at the top level or under `download`. */
export function downloadOf(answer: unknown): Download | null {
  return downloadIn(answer) ?? (isRecord(answer) ? downloadIn(answer['download']) : null);
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

async function replaceAt(args: {
  value: unknown;
  segments: string[];
  replace: (path: string) => Promise<string>;
}): Promise<unknown> {
  const [head, ...rest] = args.segments;
  if (head === undefined) {
    return typeof args.value === 'string' ? args.replace(args.value) : args.value;
  }
  if (head === '*') {
    if (!Array.isArray(args.value)) {
      return args.value;
    }
    const items: unknown[] = [];
    for (const item of args.value) {
      items.push(await replaceAt({ value: item, segments: rest, replace: args.replace }));
    }
    return items;
  }
  if (!isRecord(args.value) || !(head in args.value)) {
    return args.value;
  }
  const next = await replaceAt({ value: args.value[head], segments: rest, replace: args.replace });
  return { ...args.value, [head]: next };
}

function segmentsOf(pointer: string): string[] {
  return pointer
    .split('/')
    .slice(1)
    .map((segment) => segment.replace(/~1/gu, '/').replace(/~0/gu, '~'));
}

/**
 * Uploads the local file named at each file pointer of the tool and puts its reference in its
 * place; `*` in a pointer stands for every element of an array.
 */
export async function stageFiles(args: {
  toolArgs: Record<string, unknown>;
  filePaths: string[];
  call: ToolCaller;
  fetch: typeof fetch;
}): Promise<Record<string, unknown>> {
  let result: Record<string, unknown> = args.toolArgs;
  const replace = (path: string): Promise<string> =>
    stageFile({ path, call: args.call, fetch: args.fetch });
  for (const pointer of args.filePaths) {
    const replaced = await replaceAt({ value: result, segments: segmentsOf(pointer), replace });
    if (isRecord(replaced)) {
      result = replaced;
    }
  }
  return result;
}

async function saveDownload(args: { answer: unknown; out: string; deps: RunDeps }): Promise<void> {
  const download = downloadOf(args.answer);
  if (download === null) {
    throw new CliError(`--${OUT_FLAG} needs an answer with a download link; this one has none`);
  }
  const file = (await isDirectory(args.out)) ? join(args.out, download.filename) : args.out;
  await downloadTo({ url: download.url, file, fetch: args.deps.fetch });
  args.deps.print(file);
}

function firstString(values: unknown[]): string | null {
  const found = values.find((value) => typeof value === 'string' && value !== '');
  return typeof found === 'string' ? found : null;
}

/**
 * The flags with `--version` set to the head of the graph when the tool is scoped to a graph
 * version, the graph is named and no version is given by a flag, `--input` or the placement.
 */
export async function withHeadVersion(args: {
  call: ToolCaller;
  tool: ToolEntry;
  fixed: Record<string, unknown>;
  flags: Record<string, unknown>;
  defaultProject: string | null;
  readFile: (path: string) => Promise<string>;
}): Promise<Record<string, unknown>> {
  if (!defaultsToHeadVersion(args.tool)) {
    return args.flags;
  }
  const text = args.flags[INPUT_FLAG];
  const input = await parseInputObject({
    text: text === undefined ? undefined : String(text),
    readFile: args.readFile,
  });
  const scope = (param: string): string | null =>
    firstString([args.fixed[param], args.flags[flagNameOf(param)], input[param]]);

  const graph = scope('entityId');
  const project = scope('projectId') ?? args.defaultProject;
  if (scope('versionId') !== null || graph === null || project === null) {
    return args.flags;
  }
  const node = await findGraphNode({ call: args.call, project, graph });
  return { ...args.flags, [flagNameOf('versionId')]: node.versionId };
}

/** Runs a generated command: assembles the arguments, uploads files, calls, prints or saves. */
export async function runTool(args: {
  deps: RunDeps;
  tool: ToolEntry;
  fixed: Record<string, unknown>;
  argv: Record<string, unknown>;
}): Promise<void> {
  const { deps, tool } = args;
  const defaultProject = await getDefaultProject(deps.host, deps.dir);
  const readFile = deps.readFile ?? ((path: string) => readFileFromDisk(path, 'utf8'));
  const flags = await withHeadVersion({
    call: deps.call,
    tool,
    fixed: args.fixed,
    flags: args.argv,
    defaultProject,
    readFile,
  });
  const assembled = await assembleArgs({
    tool,
    flags,
    fixed: args.fixed,
    defaultProject,
    readFile,
  });
  const toolArgs = await stageFiles({
    toolArgs: assembled,
    filePaths: tool.filePaths,
    call: deps.call,
    fetch: deps.fetch,
  });
  const answer = await deps.call(tool.name, toolArgs);
  const out = args.argv[OUT_FLAG];

  if (typeof out === 'string' && !isRefusal(answer)) {
    await saveDownload({ answer, out, deps });
    return;
  }
  printAnswer(answer, deps);
}

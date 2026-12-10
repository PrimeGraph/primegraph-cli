import { extname } from 'node:path';

import { parse as parseYaml } from 'yaml';

import { CliError } from '../output/errors';

import { flagNameOf } from './flags';
import type { ToolEntry, ToolParam } from './manifest';

export const INPUT_FLAG = 'input';

const YAML_EXTENSIONS = new Set(['.yaml', '.yml']);

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function readArgumentFile(args: {
  path: string;
  readFile: (p: string) => Promise<string>;
}): Promise<string> {
  try {
    return await args.readFile(args.path);
  } catch (error) {
    throw new CliError(`Cannot read ${args.path}: ${messageOf(error)}`);
  }
}

/** JSON text, or `@path` to a JSON file or (by its extension) a YAML file. */
export async function parseJsonArgument(args: {
  text: string;
  readFile: (p: string) => Promise<string>;
}): Promise<unknown> {
  if (!args.text.startsWith('@')) {
    return parseText({ text: args.text, yaml: false, source: 'the JSON argument' });
  }

  const path = args.text.slice(1);
  if (path === '') {
    throw new CliError('A file argument needs a path after @');
  }
  const text = await readArgumentFile({ path, readFile: args.readFile });
  return parseText({ text, yaml: YAML_EXTENSIONS.has(extname(path).toLowerCase()), source: path });
}

function parseText(args: { text: string; yaml: boolean; source: string }): unknown {
  try {
    return args.yaml ? parseYaml(args.text) : JSON.parse(args.text);
  } catch (error) {
    throw new CliError(`Cannot parse ${args.source}: ${messageOf(error)}`);
  }
}

/** The value of `--input`: an object as JSON text or `@file`; absent means an empty object. */
export async function parseInputObject(args: {
  text: string | undefined;
  readFile: (p: string) => Promise<string>;
}): Promise<Record<string, unknown>> {
  if (args.text === undefined) {
    return {};
  }
  const value = await parseJsonArgument({ text: args.text, readFile: args.readFile });
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new CliError(`--${INPUT_FLAG} must be an object`);
  }
  return { ...(value as Record<string, unknown>) };
}

function baseObject(args: {
  flags: Record<string, unknown>;
  readFile: (p: string) => Promise<string>;
}): Promise<Record<string, unknown>> {
  const input = args.flags[INPUT_FLAG];
  return parseInputObject({
    text: input === undefined ? undefined : String(input),
    readFile: args.readFile,
  });
}

async function convertFlag(args: {
  param: ToolParam;
  value: unknown;
  readFile: (p: string) => Promise<string>;
}): Promise<unknown> {
  const { param, value } = args;
  switch (param.kind) {
    case 'json':
      return parseJsonArgument({ text: String(value), readFile: args.readFile });
    case 'number':
      if (typeof value !== 'number' || Number.isNaN(value)) {
        throw new CliError(`--${flagNameOf(param.name)} takes a number`);
      }
      return value;
    case 'string-array':
      return (Array.isArray(value) ? value : [value]).map(String);
    case 'boolean':
      return Boolean(value);
    default:
      return String(value);
  }
}

function absentValue(args: {
  param: ToolParam;
  base: Record<string, unknown>;
  defaultProject: string | null;
}): { set: boolean; value?: unknown } {
  const { param, base } = args;
  if (param.name in base) {
    return { set: true, value: base[param.name] };
  }
  if (param.name === 'projectId' && args.defaultProject !== null) {
    return { set: true, value: args.defaultProject };
  }
  if (!param.required) {
    return { set: false };
  }
  if (param.nullable) {
    return { set: true, value: null };
  }
  throw new CliError(`Missing required flag --${flagNameOf(param.name)}`);
}

/**
 * The argument object of a tool call: `--input` as the base, the explicit flags over it, the
 * fixed values of the command's placement over both. Flags are keyed by their flag names.
 */
export async function assembleArgs(args: {
  tool: ToolEntry;
  flags: Record<string, unknown>;
  fixed: Record<string, unknown>;
  defaultProject: string | null;
  readFile: (p: string) => Promise<string>;
}): Promise<Record<string, unknown>> {
  const result = await baseObject({ flags: args.flags, readFile: args.readFile });

  for (const param of args.tool.params) {
    if (param.name in args.fixed) {
      result[param.name] = args.fixed[param.name];
      continue;
    }
    const value = args.flags[flagNameOf(param.name)];
    if (value !== undefined) {
      result[param.name] = await convertFlag({ param, value, readFile: args.readFile });
      continue;
    }
    const absent = absentValue({ param, base: result, defaultProject: args.defaultProject });
    if (absent.set) {
      result[param.name] = absent.value;
    }
  }

  return result;
}

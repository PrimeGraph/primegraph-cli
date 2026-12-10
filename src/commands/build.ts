import type { Argv, CommandModule, Options } from 'yargs';

import { INPUT_FLAG } from './args';
import { flagNameOf } from './flags';
import { defaultsToHeadVersion } from './graph-lookup';
import type { ToolEntry, ToolManifest, ToolParam } from './manifest';
import type { Placement } from './resource-map';
import type { ToolCaller } from '../mcp/client';
import type { OutputFormat } from '../output/render';

export const OUT_FLAG = 'out';

export interface CommandRuntime {
  call: ToolCaller;
  format: OutputFormat;
  print: (text: string) => void;
}

/** Runs a mounted tool: `fixed` are the values its placement sets, `argv` the parsed flags. */
export type RunTool = (
  tool: ToolEntry,
  fixed: Record<string, unknown>,
  argv: Record<string, unknown>,
) => Promise<void>;

interface Leaf {
  tool: ToolEntry;
  fixed: Record<string, unknown>;
}

interface Node {
  children: Map<string, Node>;
  leaf: Leaf | null;
}

function newNode(): Node {
  return { children: new Map(), leaf: null };
}

/** The first sentence of the first line, for listings. */
export function summaryOf(description: string): string {
  const line = description.split('\n', 1)[0] ?? '';
  const end = line.search(/\.(\s|$)/u);
  return (end === -1 ? line : line.slice(0, end + 1)).trim();
}

function mount(args: { root: Node; path: string[]; leaf: Leaf }): void {
  const where = args.path.join(' ');
  if (args.path.length === 0) {
    throw new Error(`The tool ${args.leaf.tool.name} has an empty placement`);
  }

  let node = args.root;
  for (const segment of args.path) {
    if (node.leaf !== null) {
      throw new Error(`The command "${where}" sits below the command of ${node.leaf.tool.name}`);
    }
    const next = node.children.get(segment) ?? newNode();
    node.children.set(segment, next);
    node = next;
  }

  if (node.leaf !== null || node.children.size > 0) {
    throw new Error(`The command "${where}" of ${args.leaf.tool.name} is already taken`);
  }
  node.leaf = args.leaf;
}

const HEAD_VERSION_NOTE = 'defaults to the head version of the graph';

function describeParam(tool: ToolEntry, param: ToolParam): string {
  if (param.name !== 'versionId' || !defaultsToHeadVersion(tool)) {
    return param.description;
  }
  return param.description === ''
    ? HEAD_VERSION_NOTE
    : `${param.description}; ${HEAD_VERSION_NOTE}`;
}

function optionOf(tool: ToolEntry, param: ToolParam): Options {
  const describe = describeParam(tool, param);
  switch (param.kind) {
    case 'number':
      return { type: 'number', describe };
    case 'boolean':
      return { type: 'boolean', describe };
    case 'enum':
      return { type: 'string', choices: param.enum ?? [], describe };
    case 'string-array':
      return { type: 'string', array: true, describe };
    case 'json':
      return { type: 'string', describe: `${describe} (JSON, or @file with JSON or YAML)`.trim() };
    default:
      return { type: 'string', describe };
  }
}

function leafCommand(args: {
  name: string;
  path: string[];
  leaf: Leaf;
  run: RunTool;
}): CommandModule {
  const { tool, fixed } = args.leaf;
  return {
    command: args.name,
    describe: summaryOf(tool.description),
    builder: (yargs: Argv) => {
      let built = yargs.usage(`$0 ${args.path.join(' ')} [options]\n\n${tool.description}`);
      for (const param of tool.params) {
        if (!(param.name in fixed)) {
          built = built.option(flagNameOf(param.name), optionOf(tool, param));
        }
      }
      return built
        .option(INPUT_FLAG, {
          type: 'string',
          describe:
            'The whole argument object: JSON, or @file with JSON or YAML; flags override it',
        })
        .option(OUT_FLAG, {
          type: 'string',
          describe: 'Save the file of an answer that carries a download link: a path or a folder',
        });
    },
    handler: async (argv: Record<string, unknown>) => {
      await args.run(tool, fixed, argv);
    },
  };
}

interface Tree {
  run: RunTool;
  /** Group descriptions keyed by the space-joined group path. */
  descriptions: Record<string, string>;
}

function groupCommand(args: {
  name: string;
  path: string[];
  node: Node;
  tree: Tree;
}): CommandModule {
  const where = args.path.join(' ');
  return {
    command: args.name,
    describe: args.tree.descriptions[where] ?? `${where} commands`,
    builder: (yargs: Argv) =>
      yargs
        .command(commandsOf({ node: args.node, path: args.path, tree: args.tree }))
        .demandCommand(1, `Name a ${where} command`),
    handler: () => undefined,
  };
}

function commandsOf(args: { node: Node; path: string[]; tree: Tree }): CommandModule[] {
  return [...args.node.children.entries()]
    .sort(([left], [right]) => (left < right ? -1 : Number(left > right)))
    .map(([name, child]) => {
      const path = [...args.path, name];
      return child.leaf === null
        ? groupCommand({ name, path, node: child, tree: args.tree })
        : leafCommand({ name, path, leaf: child.leaf, run: args.tree.run });
    });
}

/**
 * The command tree of the mapped tools, one top-level command per first path segment. The
 * scope flag `--version` is a version id here, so the root parser must turn yargs' own version
 * flag off.
 */
export function buildGeneratedCommands(args: {
  manifest: ToolManifest;
  map: Record<string, Placement[]>;
  run: RunTool;
  /** Group descriptions keyed by the space-joined group path; a missing one reads "<path> commands". */
  descriptions?: Record<string, string>;
}): CommandModule[] {
  const root = newNode();
  for (const tool of args.manifest.tools) {
    for (const placement of args.map[tool.name] ?? []) {
      mount({ root, path: placement.path, leaf: { tool, fixed: placement.fixed ?? {} } });
    }
  }
  return commandsOf({
    node: root,
    path: [],
    tree: { run: args.run, descriptions: args.descriptions ?? {} },
  });
}

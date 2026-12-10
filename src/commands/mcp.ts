import { readFile as readFileFromDisk } from 'node:fs/promises';
import type { Argv, CommandModule } from 'yargs';

import { INPUT_FLAG, parseInputObject } from './args';
import { summaryOf } from './build';
import type { ToolManifest } from './manifest';
import { printAnswer } from './run';
import type { ToolCaller } from '../mcp/client';
import { render, type OutputFormat } from '../output/render';

export interface McpCommandDeps {
  call: ToolCaller & { listTools(): Promise<unknown> };
  print: (text: string) => void;
  format: OutputFormat;
  /** Sets the exit code of the process without ending it; a refusal sets 1. */
  setExitCode: (code: number) => void;
  manifest: ToolManifest;
  readFile?: (path: string) => Promise<string>;
}

interface Listed {
  name: string;
  description: string;
}

function listedOf(value: unknown): Listed[] {
  const tools = (value as { tools?: unknown } | null)?.tools;
  if (!Array.isArray(tools)) {
    return [];
  }
  return tools.map((tool: unknown) => {
    const entry = (tool ?? {}) as { name?: unknown; description?: unknown };
    return {
      name: String(entry.name ?? ''),
      description: summaryOf(typeof entry.description === 'string' ? entry.description : ''),
    };
  });
}

function table(tools: Listed[]): string {
  const width = Math.max(0, ...tools.map((tool) => tool.name.length));
  return tools
    .map((tool) => `${tool.name.padEnd(width)}  ${tool.description}`.trimEnd())
    .join('\n');
}

function toolsCommand(deps: McpCommandDeps): CommandModule {
  return {
    command: 'tools',
    describe: 'List the tools of the server',
    builder: (yargs: Argv) =>
      yargs.option('live', {
        type: 'boolean',
        describe: 'Ask the server instead of the list this CLI was built with',
      }),
    handler: async (argv: Record<string, unknown>) => {
      const tools =
        argv['live'] === true
          ? listedOf(await deps.call.listTools())
          : listedOf({ tools: deps.manifest.tools });
      deps.print(deps.format === 'json' ? render(tools, 'json') : table(tools));
    },
  };
}

function callCommand(deps: McpCommandDeps): CommandModule {
  return {
    command: 'call <tool>',
    describe: 'Call any tool of the server by its name',
    builder: (yargs: Argv) =>
      yargs
        .positional('tool', { type: 'string', describe: 'The tool name', demandOption: true })
        .option(INPUT_FLAG, {
          type: 'string',
          describe: 'The argument object: JSON, or @file with JSON or YAML',
        }),
    handler: async (argv: Record<string, unknown>) => {
      const input = argv[INPUT_FLAG];
      const args = await parseInputObject({
        text: input === undefined ? undefined : String(input),
        readFile: deps.readFile ?? ((path) => readFileFromDisk(path, 'utf8')),
      });
      printAnswer(await deps.call(String(argv['tool']), args), deps);
    },
  };
}

/** `mcp tools [--live]` and `mcp call <tool> [--input <json|@file>]`. */
export function mcpCommand(deps: McpCommandDeps): CommandModule {
  return {
    command: 'mcp',
    describe: 'Talk to the MCP server directly',
    builder: (yargs: Argv) =>
      yargs
        .command(toolsCommand(deps))
        .command(callCommand(deps))
        .demandCommand(1, 'Name an mcp command'),
    handler: () => undefined,
  };
}

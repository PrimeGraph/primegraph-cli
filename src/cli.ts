import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import yargs, { type Argv } from 'yargs';

import { accessTokenFor } from './auth/session';
import { authCommand } from './commands/auth';
import { buildGeneratedCommands } from './commands/build';
import { codeCommand } from './commands/code';
import { configCommand } from './commands/config';
import tools from './commands/generated/tools.json';
import type { ToolManifest } from './commands/manifest';
import { mcpCommand } from './commands/mcp';
import { GROUP_DESCRIPTIONS, type Placement, RESOURCE_MAP } from './commands/resource-map';
import { runTool } from './commands/run';
import { resolveHost } from './config/host';
import { configDir } from './config/paths';
import { createToolCaller, type ToolCallerHandle } from './mcp/client';
import { CliError } from './output/errors';
import { OUTPUT_FORMATS, type OutputFormat } from './output/render';

export interface CliDeps {
  call: ToolCallerHandle;
  print: (text: string) => void;
  printError: (text: string) => void;
  fetch: typeof fetch;
  /** Sets the exit code of the process without ending it; a product refusal sets 1. */
  setExitCode: (code: number) => void;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  manifest: ToolManifest;
  map: Record<string, Placement[]>;
}

const MAX_HELP_WIDTH = 120;

/** A command line yargs refused: an unknown command or flag, a missing argument. */
export class UsageError extends CliError {
  constructor(message: string) {
    super(message, 2);
    this.name = 'UsageError';
  }
}

/** Both `src/` under tsx and the bundle in `dist/` sit one level below the package root. */
export function packageVersion(): string {
  const pkg = createRequire(import.meta.url)('../package.json') as { version: string };
  return pkg.version;
}

/** One tool caller for the process, connected on the first call only. */
export function lazyToolCaller(create: () => ToolCallerHandle): ToolCallerHandle {
  let caller: ToolCallerHandle | null = null;
  const get = (): ToolCallerHandle => {
    caller ??= create();
    return caller;
  };
  const call = (name: string, args: Record<string, unknown>): Promise<unknown> => get()(name, args);
  return Object.assign(call, {
    listTools: () => get().listTools(),
    close: async () => {
      if (caller !== null) {
        await caller.close();
      }
    },
  });
}

interface Location {
  host: string;
  /** The config directory: settings and credentials. */
  dir: string;
}

function locate(env: NodeJS.ProcessEnv): Location {
  return {
    host: resolveHost(env),
    dir: configDir({ env, platform: process.platform, home: homedir() }),
  };
}

function defaultCaller(location: Location): ToolCallerHandle {
  return lazyToolCaller(() =>
    createToolCaller({
      host: location.host,
      token: () => accessTokenFor(location.host, { dir: location.dir }),
    }),
  );
}

function writeError(text: string): void {
  process.stderr.write(`${text}\n`);
}

function defaultDeps(location: Location): CliDeps {
  return {
    call: defaultCaller(location),
    print: (text) => {
      process.stdout.write(`${text}\n`);
    },
    printError: writeError,
    fetch,
    setExitCode: (code) => {
      process.exitCode = code;
    },
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: Date.now,
    manifest: tools as ToolManifest,
    map: RESOURCE_MAP,
  };
}

/**
 * The root parser. The commands read the output format when they run, after the global
 * `--format` is parsed, so the shared runtime exposes it through a getter.
 */
export function createCli(args: {
  argv: string[];
  env: NodeJS.ProcessEnv;
  deps?: Partial<CliDeps>;
}): Argv {
  const { host, dir } = locate(args.env);
  const deps: CliDeps = { ...defaultDeps({ host, dir }), ...args.deps };
  const state = { format: 'yaml' as OutputFormat, versionShown: false };
  const runtime = {
    ...deps,
    host,
    dir,
    get format(): OutputFormat {
      return state.format;
    },
  };

  const parser = yargs(args.argv);
  return parser
    .scriptName('primegraph')
    .usage('$0 <command> [options]\n\nThe PrimeGraph command-line tool.')
    .version(false)
    .option('version', { type: 'boolean', describe: 'Show the version', global: false })
    .option('format', {
      type: 'string',
      choices: OUTPUT_FORMATS,
      default: 'yaml',
      global: true,
      describe: 'The output format',
    })
    .middleware((argv) => {
      state.format = argv['format'] === 'json' ? 'json' : 'yaml';
      if (argv['version'] === true && argv._.length === 0) {
        state.versionShown = true;
        deps.print(packageVersion());
      }
    }, true)
    .command(authCommand(runtime))
    .command(configCommand(runtime))
    .command(codeCommand(runtime))
    .command(mcpCommand(runtime))
    .command(
      buildGeneratedCommands({
        manifest: deps.manifest,
        map: deps.map,
        descriptions: GROUP_DESCRIPTIONS,
        run: (tool, fixed, argv) => runTool({ deps: runtime, tool, fixed, argv }),
      }),
    )
    .strict()
    .exitProcess(false)
    .demandCommand(1)
    .recommendCommands()
    .help()
    .wrap(Math.min(MAX_HELP_WIDTH, parser.terminalWidth() || MAX_HELP_WIDTH))
    .fail((message, error) => {
      if (error) {
        throw error;
      }
      if (!state.versionShown) {
        throw new UsageError(message);
      }
    });
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function reportFailure(args: {
  error: unknown;
  env: NodeJS.ProcessEnv;
  printError: (text: string) => void;
}): number {
  const { error, printError } = args;
  if (error instanceof UsageError) {
    printError(`${error.message}\nRun "primegraph --help" for the commands and their flags.`);
    return error.exitCode;
  }
  if (error instanceof CliError) {
    printError(error.message);
    return error.exitCode;
  }
  const stack = error instanceof Error ? error.stack : undefined;
  printError(args.env['PRIMEGRAPH_DEBUG'] && stack ? stack : messageOf(error));
  return 1;
}

/**
 * Runs one command line and answers the exit code: 0, 1 for a failure or a refusal of the
 * product, 2 for a command line that was refused. The tool caller is closed in every case, so
 * an open connection never holds the process.
 */
export async function runCli(args: {
  argv: string[];
  env: NodeJS.ProcessEnv;
  deps?: Partial<CliDeps>;
}): Promise<number> {
  let exitCode = 0;
  const printError = args.deps?.printError ?? writeError;
  let call: ToolCallerHandle | null = args.deps?.call ?? null;
  try {
    const location = locate(args.env);
    call ??= defaultCaller(location);
    const deps: Partial<CliDeps> = {
      ...args.deps,
      call,
      printError,
      setExitCode: (code) => {
        exitCode = code;
      },
    };
    await createCli({ argv: args.argv, env: args.env, deps }).parseAsync();
  } catch (error) {
    exitCode = reportFailure({ error, env: args.env, printError });
  } finally {
    await call?.close();
  }
  return exitCode;
}

import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Argv, CommandModule } from 'yargs';

import { type Download, downloadOf, isRefusal, printAnswer } from './run';
import { getDefaultProject } from '../config/settings';
import { downloadTo } from '../files/download';
import { unpackArchive } from '../files/unpack';
import type { ToolCaller } from '../mcp/client';
import { CliError } from '../output/errors';
import { render, type OutputFormat } from '../output/render';

export interface CodeCommandDeps {
  call: ToolCaller;
  print: (text: string) => void;
  /** Progress lines; stdout carries only the result. */
  printError: (text: string) => void;
  fetch: typeof fetch;
  format: OutputFormat;
  setExitCode: (code: number) => void;
  host: string;
  dir: string;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}

export const LANGUAGES = ['TypeScript', 'Python', 'Go', 'Kotlin', 'Swift'] as const;

export type Language = (typeof LANGUAGES)[number];

const POLL_INTERVAL_MS = 3000;

const POLL_DEADLINE_MS = 30 * 60 * 1000;

const PAGE_LIMIT = 200;

const MAX_PAGES = 10_000;

/** The `graphKind` of `export_graph_code` for each kind of the project graph. */
const TOOL_KIND_OF: Record<string, string> = {
  ModelsGraph: 'models',
  BackendGraph: 'backend',
  FrontendGraph: 'frontend',
  DatabaseGraph: 'database',
  DatabaseConnectorGraph: 'connector',
  ScreenKitGraph: 'screenKit',
};

const LANGUAGE_KINDS = new Set(['models', 'connector']);

const REPORTED_STEP_STATES = new Set(['finished', 'failed', 'skipped']);

interface PullOptions {
  project: string;
  graph: string | null;
  version: string | null;
  language: Language | null;
  out: string;
  archive: boolean;
  force: boolean;
}

interface GraphNode {
  entityId: string;
  graphKind: string;
  versionId: string;
  name: string;
}

interface TransferStep {
  key: string;
  label: string;
  state: string;
  error: string | null;
}

interface TransferStatus {
  state: string;
  error: string | null;
  steps: TransferStep[];
  download: Download | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function nullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

export function normalizeLanguage(value: string): Language {
  const found = LANGUAGES.find((language) => language.toLowerCase() === value.toLowerCase());
  if (found === undefined) {
    throw new CliError(`--language must be one of ${LANGUAGES.join(', ')}; got ${value}`, 2);
  }
  return found;
}

function nodeOf(value: unknown): GraphNode | null {
  if (!isRecord(value)) {
    return null;
  }
  return {
    entityId: stringOf(value['entityId']),
    graphKind: stringOf(value['graphKind']),
    versionId: stringOf(value['versionId']),
    name: stringOf(value['name']),
  };
}

async function findGraphNode(args: {
  deps: CodeCommandDeps;
  project: string;
  graph: string;
}): Promise<GraphNode> {
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const answer = await args.deps.call('get_project_graph', {
      projectId: args.project,
      limit: PAGE_LIMIT,
      ...(after === null ? {} : { after }),
    });
    if (!isRecord(answer) || isRefusal(answer)) {
      throw new CliError(
        `Cannot read the project graph of ${args.project}:\n${render(answer, 'yaml')}`,
      );
    }
    const nodes = Array.isArray(answer['nodes']) ? answer['nodes'].map(nodeOf) : [];
    const found = nodes.find((node) => node !== null && node.entityId === args.graph);
    if (found) {
      return found;
    }
    after = nullableString(answer['next']);
    if (after === null) {
      break;
    }
  }
  throw new CliError(`The graph ${args.graph} is not on the project graph of ${args.project}`);
}

function toolKindOf(node: GraphNode): string {
  const kind = TOOL_KIND_OF[node.graphKind];
  if (kind === undefined) {
    throw new CliError(
      `The graph ${node.entityId} has a kind this CLI does not know: ${node.graphKind}`,
    );
  }
  return kind;
}

function checkLanguage(args: { kind: string; node: GraphNode; language: Language | null }): void {
  const picked = LANGUAGE_KINDS.has(args.kind);
  if (picked && args.language === null) {
    throw new CliError(
      `The ${args.kind} graph ${args.node.name} needs --language ` +
        `(${LANGUAGES.join(', ')}); a models or connector graph is emitted in the language you pick`,
      2,
    );
  }
  if (!picked && args.language !== null) {
    throw new CliError(
      `The ${args.kind} graph ${args.node.name} emits in its own language; drop --language ` +
        '(it applies to models and connector graphs only)',
      2,
    );
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function keepArchive(args: {
  deps: CodeCommandDeps;
  download: Download;
  options: PullOptions;
}): Promise<void> {
  const archive = resolve(args.options.out, args.download.filename);
  if (!args.options.force && (await exists(archive))) {
    throw new CliError(`${archive} already exists; pass --force to replace it.`);
  }
  args.deps.printError(`Downloading ${args.download.filename}`);
  const { bytes } = await downloadTo({
    url: args.download.url,
    file: archive,
    fetch: args.deps.fetch,
  });
  args.deps.print(render({ archive, bytes }, args.deps.format));
}

async function unpackDownload(args: {
  deps: CodeCommandDeps;
  download: Download;
  options: PullOptions;
}): Promise<void> {
  const out = resolve(args.options.out);
  const temp = await mkdtemp(join(tmpdir(), 'primegraph-'));
  try {
    const archive = join(temp, args.download.filename);
    args.deps.printError(`Downloading ${args.download.filename}`);
    const { bytes } = await downloadTo({
      url: args.download.url,
      file: archive,
      fetch: args.deps.fetch,
    });
    args.deps.printError(`Unpacking into ${out}`);
    const { roots } = await unpackArchive({ archive, out, force: args.options.force });
    args.deps.print(render({ out, roots, bytes }, args.deps.format));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

function deliver(args: {
  deps: CodeCommandDeps;
  download: Download;
  options: PullOptions;
}): Promise<void> {
  return args.options.archive ? keepArchive(args) : unpackDownload(args);
}

async function pullGraph(args: {
  deps: CodeCommandDeps;
  options: PullOptions;
  graph: string;
}): Promise<void> {
  const { deps, options } = args;
  const node = await findGraphNode({ deps, project: options.project, graph: args.graph });
  const kind = toolKindOf(node);
  checkLanguage({ kind, node, language: options.language });
  const versionId = options.version ?? node.versionId;

  deps.printError(`Compiling ${node.name} (${kind}, version ${versionId})`);
  const answer = await deps.call('export_graph_code', {
    projectId: options.project,
    entityId: node.entityId,
    versionId,
    graphKind: kind,
    language: options.language,
  });
  if (isRefusal(answer)) {
    printAnswer(answer, deps);
    return;
  }
  const download = downloadOf(answer);
  if (download === null) {
    throw new CliError(
      `The server answered the export without a download link:\n${render(answer, 'yaml')}`,
    );
  }
  await deliver({ deps, download, options });
}

function stepOf(value: unknown): TransferStep | null {
  if (!isRecord(value)) {
    return null;
  }
  return {
    key: stringOf(value['key']),
    label: stringOf(value['label']),
    state: stringOf(value['state']),
    error: nullableString(value['error']),
  };
}

function transferOf(answer: unknown): TransferStatus {
  const transfer = isRecord(answer) ? answer['transfer'] : null;
  if (!isRecord(answer) || !isRecord(transfer)) {
    throw new CliError(
      `The server answered the transfer in an unknown shape:\n${render(answer, 'yaml')}`,
    );
  }
  const steps = Array.isArray(transfer['steps']) ? transfer['steps'].map(stepOf) : [];
  return {
    state: stringOf(transfer['state']),
    error: nullableString(transfer['error']),
    steps: steps.filter((step): step is TransferStep => step !== null),
    download: downloadOf(answer),
  };
}

function stepLine(step: TransferStep): string {
  return step.error === null
    ? `${step.label}: ${step.state}`
    : `${step.label}: ${step.state}: ${step.error}`;
}

function reportSteps(args: {
  status: TransferStatus;
  reported: Set<string>;
  printError: (text: string) => void;
}): void {
  for (const step of args.status.steps) {
    if (REPORTED_STEP_STATES.has(step.state) && !args.reported.has(step.key)) {
      args.reported.add(step.key);
      args.printError(stepLine(step));
    }
  }
}

function isOver(status: TransferStatus): boolean {
  return status.state === 'finished' || status.error !== null;
}

function failureOf(status: TransferStatus): string | null {
  const failed = status.steps.filter((step) => step.state === 'failed');
  if (status.error === null && failed.length === 0) {
    return null;
  }
  const lines = failed.map((step) => `  ${stepLine(step)}`);
  return [`The code export failed: ${status.error ?? 'a step failed'}`, ...lines].join('\n');
}

async function followTransfer(args: {
  deps: CodeCommandDeps;
  project: string;
  transferId: string;
}): Promise<TransferStatus> {
  const { deps } = args;
  const deadline = deps.now() + POLL_DEADLINE_MS;
  const reported = new Set<string>();
  while (deps.now() < deadline) {
    const answer = await deps.call('get_project_transfer', {
      projectId: args.project,
      transferId: args.transferId,
    });
    if (isRefusal(answer)) {
      throw new CliError(`Cannot read the transfer ${args.transferId}:\n${render(answer, 'yaml')}`);
    }
    const status = transferOf(answer);
    reportSteps({ status, reported, printError: deps.printError });
    if (isOver(status)) {
      return status;
    }
    await deps.sleep(POLL_INTERVAL_MS);
  }
  throw new CliError(
    `The code export ${args.transferId} did not finish in ${POLL_DEADLINE_MS / 60_000} minutes; ` +
      `follow it with: primegraph mcp call get_project_transfer --input ` +
      `'{"projectId":"${args.project}","transferId":"${args.transferId}"}'`,
  );
}

async function pullProject(args: { deps: CodeCommandDeps; options: PullOptions }): Promise<void> {
  const { deps, options } = args;
  if (options.language !== null) {
    throw new CliError(
      '--language applies to a graph (--graph); a project exports every language',
      2,
    );
  }
  deps.printError(`Starting the code export of the project ${options.project}`);
  const started = await deps.call('export_project_code', {
    projectId: options.project,
    projectGraphVersionId: options.version,
  });
  if (isRefusal(started)) {
    printAnswer(started, deps);
    return;
  }
  if (!isRecord(started) || typeof started['transferId'] !== 'string') {
    throw new CliError(`The server did not start the code export:\n${render(started, 'yaml')}`);
  }
  const status = await followTransfer({
    deps,
    project: options.project,
    transferId: started['transferId'],
  });
  const failure = failureOf(status);
  if (failure !== null) {
    throw new CliError(failure);
  }
  if (status.download === null) {
    throw new CliError('The code export finished without an archive to download');
  }
  await deliver({ deps, download: status.download, options });
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

async function optionsOf(
  deps: CodeCommandDeps,
  argv: Record<string, unknown>,
): Promise<PullOptions> {
  const project = optionalString(argv['project']) ?? (await getDefaultProject(deps.host, deps.dir));
  if (project === null) {
    throw new CliError(
      'Name the project: --project <id>, or set a default with: primegraph config set project <id>',
      2,
    );
  }
  const language = optionalString(argv['language']);
  return {
    project,
    graph: optionalString(argv['graph']),
    version: optionalString(argv['version']),
    language: language === null ? null : normalizeLanguage(language),
    out: optionalString(argv['out']) ?? '.',
    archive: argv['archive'] === true,
    force: argv['force'] === true,
  };
}

async function runPull(deps: CodeCommandDeps, argv: Record<string, unknown>): Promise<void> {
  const options = await optionsOf(deps, argv);
  if (options.graph === null) {
    await pullProject({ deps, options });
    return;
  }
  await pullGraph({ deps, options, graph: options.graph });
}

function pullBuilder(yargs: Argv): Argv {
  return yargs
    .usage(
      '$0 code pull --project <id> --graph <id> [--version <id>] [--language <lang>] --out <dir>\n' +
        '$0 code pull --project <id> [--version <id>] --out <dir>\n\n' +
        'Fetches the generated code of a graph, or of the whole project without --graph, and ' +
        'unpacks it into --out as the archive holds it.',
    )
    .option('project', {
      type: 'string',
      describe: 'Project ID; the default project of this host when absent',
    })
    .option('graph', {
      type: 'string',
      describe: 'Graph entity ID; without it the whole project is exported',
    })
    .option('version', {
      type: 'string',
      describe:
        'Graph version ID (or project graph version ID without --graph); the head when absent',
    })
    .option('language', {
      type: 'string',
      describe: `The language of a models or connector graph: ${LANGUAGES.join(', ')}`,
    })
    .option('out', { type: 'string', default: '.', describe: 'The folder to unpack into' })
    .option('archive', {
      type: 'boolean',
      default: false,
      describe: 'Keep the .tar.gz in --out instead of unpacking it',
    })
    .option('force', {
      type: 'boolean',
      default: false,
      describe: 'Replace a root folder (or archive) that already exists in --out',
    });
}

/** `code pull`: the generated code of a graph or of a project, unpacked into a folder. */
export function codeCommand(deps: CodeCommandDeps): CommandModule {
  return {
    command: 'code',
    describe: 'Fetch the generated code of a graph or a project',
    builder: (yargs: Argv) =>
      yargs
        .command({
          command: 'pull',
          describe: 'Download and unpack the generated code',
          builder: pullBuilder,
          handler: (argv: Record<string, unknown>) => runPull(deps, argv),
        })
        .demandCommand(1, 'Name a code command'),
    handler: () => undefined,
  };
}

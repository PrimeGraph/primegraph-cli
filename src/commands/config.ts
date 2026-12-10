import type { Argv, CommandModule } from 'yargs';

import { getDefaultProject, setDefaultProject } from '../config/settings';
import { CliError } from '../output/errors';
import { render, type OutputFormat } from '../output/render';

export interface ConfigCommandDeps {
  print: (text: string) => void;
  format: OutputFormat;
  host: string;
  /** The config directory. */
  dir: string;
}

const KEYS = ['project'];

async function runSet(deps: ConfigCommandDeps, value: string): Promise<void> {
  const project = value.trim();
  if (project === '') {
    throw new CliError('The project id is empty', 2);
  }
  await setDefaultProject({ host: deps.host, project, dir: deps.dir });
  deps.print(`The default project of ${deps.host} is ${project}`);
}

async function runGet(deps: ConfigCommandDeps): Promise<void> {
  const project = await getDefaultProject(deps.host, deps.dir);
  deps.print(render({ host: deps.host, project }, deps.format));
}

async function runUnset(deps: ConfigCommandDeps): Promise<void> {
  await setDefaultProject({ host: deps.host, project: null, dir: deps.dir });
  deps.print(`${deps.host} has no default project now`);
}

/** `config set project <id>`, `config get`, `config unset project`; kept per host. */
export function configCommand(deps: ConfigCommandDeps): CommandModule {
  return {
    command: 'config',
    describe: 'Set or show the default project of this host',
    builder: (yargs: Argv) =>
      yargs
        .command({
          command: 'set <key> <value>',
          describe: 'Set a default: config set project <id>',
          builder: (y: Argv) =>
            y
              .positional('key', { type: 'string', choices: KEYS, demandOption: true })
              .positional('value', { type: 'string', demandOption: true }),
          handler: (argv: Record<string, unknown>) => runSet(deps, String(argv['value'])),
        })
        .command({
          command: 'get',
          describe: 'Show the host and the default project',
          handler: () => runGet(deps),
        })
        .command({
          command: 'unset <key>',
          describe: 'Remove a default: config unset project',
          builder: (y: Argv) =>
            y.positional('key', { type: 'string', choices: KEYS, demandOption: true }),
          handler: () => runUnset(deps),
        })
        .demandCommand(1, 'Name a config command'),
    handler: () => undefined,
  };
}

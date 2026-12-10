import { join } from 'node:path';

import { defaultConfigDir } from './paths';
import { readJson, writeJsonPrivate } from './store';

const FILE = 'config.json';

interface HostSettings {
  project?: string;
}

interface Settings {
  hosts: Record<string, HostSettings>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readSettings(dir: string): Promise<Settings> {
  const stored = await readJson(join(dir, FILE));
  const hosts: Record<string, HostSettings> = {};

  if (isRecord(stored) && isRecord(stored['hosts'])) {
    for (const [host, value] of Object.entries(stored['hosts'])) {
      if (isRecord(value) && typeof value['project'] === 'string') {
        hosts[host] = { project: value['project'] };
      }
    }
  }

  return { hosts };
}

/** The project a command works on when `--project` is not given; kept per server. */
export async function getDefaultProject(
  host: string,
  dir: string = defaultConfigDir(),
): Promise<string | null> {
  return (await readSettings(dir)).hosts[host]?.project ?? null;
}

export async function setDefaultProject(args: {
  host: string;
  project: string | null;
  dir?: string;
}): Promise<void> {
  const dir = args.dir ?? defaultConfigDir();
  const settings = await readSettings(dir);

  if (args.project === null) {
    delete settings.hosts[args.host];
  } else {
    settings.hosts[args.host] = { project: args.project };
  }

  await writeJsonPrivate(join(dir, FILE), settings);
}

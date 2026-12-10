import { join } from 'node:path';

import { isRecord } from './http';
import { defaultConfigDir } from '../config/paths';
import { readJson, writeJsonPrivate } from '../config/store';

const FILE = 'credentials.json';

export interface Credentials {
  clientId: string;
  refreshToken: string;
  accessToken: string;
  /** Epoch milliseconds at which the access token expires. */
  expiresAt: number;
}

interface CredentialsFile {
  hosts: Record<string, Credentials>;
}

function credentialsOf(value: unknown): Credentials | null {
  if (!isRecord(value)) {
    return null;
  }

  const { clientId, refreshToken, accessToken, expiresAt } = value;

  if (
    typeof clientId !== 'string' ||
    typeof refreshToken !== 'string' ||
    typeof accessToken !== 'string' ||
    typeof expiresAt !== 'number'
  ) {
    return null;
  }

  return { clientId, refreshToken, accessToken, expiresAt };
}

async function readFile(dir: string): Promise<CredentialsFile> {
  const stored = await readJson(join(dir, FILE));
  const hosts: Record<string, Credentials> = {};

  if (isRecord(stored) && isRecord(stored['hosts'])) {
    for (const [host, value] of Object.entries(stored['hosts'])) {
      const credentials = credentialsOf(value);
      if (credentials !== null) {
        hosts[host] = credentials;
      }
    }
  }

  return { hosts };
}

export async function loadCredentials(
  host: string,
  dir: string = defaultConfigDir(),
): Promise<Credentials | null> {
  return (await readFile(dir)).hosts[host] ?? null;
}

export async function saveCredentials(args: {
  host: string;
  credentials: Credentials;
  dir?: string;
}): Promise<void> {
  const dir = args.dir ?? defaultConfigDir();
  const file = await readFile(dir);
  file.hosts[args.host] = args.credentials;
  await writeJsonPrivate(join(dir, FILE), file);
}

/** True when there was a session to remove. */
export async function clearCredentials(
  host: string,
  dir: string = defaultConfigDir(),
): Promise<boolean> {
  const file = await readFile(dir);

  if (!(host in file.hosts)) {
    return false;
  }

  delete file.hosts[host];
  await writeJsonPrivate(join(dir, FILE), file);
  return true;
}

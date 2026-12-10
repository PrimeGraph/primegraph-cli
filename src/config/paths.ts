import { homedir } from 'node:os';
import { posix, win32 } from 'node:path';

const FOLDER = 'primegraph';

/** Overrides the config directory; used by tests and by anyone who keeps several profiles. */
export const CONFIG_DIR_VARIABLE = 'PRIMEGRAPH_CONFIG_DIR';

/** The per-user directory that holds the credentials and the settings. */
export function configDir(args: {
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  home: string;
}): string {
  const { env, platform, home } = args;

  if (env[CONFIG_DIR_VARIABLE]) {
    return env[CONFIG_DIR_VARIABLE];
  }

  if (platform === 'win32') {
    return win32.join(env['APPDATA'] || win32.join(home, 'AppData', 'Roaming'), FOLDER);
  }

  return posix.join(env['XDG_CONFIG_HOME'] || posix.join(home, '.config'), FOLDER);
}

export function defaultConfigDir(): string {
  return configDir({ env: process.env, platform: process.platform, home: homedir() });
}

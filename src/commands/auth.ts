import type { Argv, CommandModule } from 'yargs';

import { signIn } from '../auth/sign-in';
import { clearCredentials, loadCredentials } from '../auth/token-store';
import { NotSignedInError } from '../output/errors';
import { type OutputFormat, render } from '../output/render';

export interface AuthCommandDeps {
  call: (name: string, args: Record<string, unknown>) => Promise<unknown>;
  print: (text: string) => void;
  host: string;
  format: OutputFormat;
  /** The config directory; the per-user default when absent. */
  dir?: string;
  fetch?: typeof fetch;
  /** Opens the system browser; the `open` package when absent. */
  openBrowser?: (url: string) => Promise<void>;
}

async function openWithSystemBrowser(url: string): Promise<void> {
  const { default: open } = await import('open');
  await open(url);
}

async function runSignIn(deps: AuthCommandDeps, browser: boolean): Promise<void> {
  await signIn({
    host: deps.host,
    openBrowser: browser ? (deps.openBrowser ?? openWithSystemBrowser) : null,
    print: deps.print,
    fetch: deps.fetch,
    dir: deps.dir,
  });
  deps.print(`Signed in to ${deps.host}`);
}

async function runSignOut(deps: AuthCommandDeps): Promise<void> {
  const hadSession = await clearCredentials(deps.host, deps.dir);
  deps.print(hadSession ? `Signed out of ${deps.host}` : `There was no session on ${deps.host}`);
}

async function profileOf(deps: AuthCommandDeps): Promise<unknown> {
  if ((await loadCredentials(deps.host, deps.dir)) === null) {
    return null;
  }

  try {
    return await deps.call('get_profile', {});
  } catch (err) {
    if (err instanceof NotSignedInError) {
      return null;
    }
    throw err;
  }
}

async function runStatus(deps: AuthCommandDeps): Promise<void> {
  const profile = await profileOf(deps);
  const status =
    profile === null
      ? { host: deps.host, signedIn: false }
      : { host: deps.host, signedIn: true, profile };
  deps.print(render(status, deps.format));
}

export function authCommand(deps: AuthCommandDeps): CommandModule {
  return {
    command: 'auth <command>',
    describe: 'Sign in to PrimeGraph, sign out, or show who is signed in',
    builder: (yargs: Argv) =>
      yargs
        .command({
          command: 'sign-in',
          describe: 'Sign in through the browser',
          builder: (y: Argv) =>
            y.option('browser', {
              type: 'boolean',
              default: true,
              describe: 'Open the browser; --no-browser only prints the address',
            }),
          handler: (argv: { browser?: boolean }) => runSignIn(deps, argv.browser !== false),
        })
        .command({
          command: 'sign-out',
          describe: 'Forget the stored session of this host',
          handler: () => runSignOut(deps),
        })
        .command({
          command: 'status',
          describe: 'Show the host and the signed-in user',
          handler: () => runStatus(deps),
        })
        .demandCommand(1),
    handler: () => undefined,
  };
}

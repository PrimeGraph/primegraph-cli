import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { CliError } from '../output/errors';

function statusMessage(status: number): string {
  if (status === 403) {
    return 'The download was refused (403); the link may have expired, run the command again.';
  }
  return `The download failed with status ${status}.`;
}

async function writeBody(response: Response, partial: string): Promise<void> {
  if (response.body === null) {
    await writeFile(partial, new Uint8Array());
    return;
  }
  await pipeline(Readable.fromWeb(response.body), createWriteStream(partial));
}

/** Streams to `<file>.partial` and renames it onto `file`, so a failure never leaves a file. */
export async function downloadTo(args: {
  url: string;
  file: string;
  fetch?: typeof fetch;
}): Promise<{ bytes: number }> {
  const doFetch = args.fetch ?? fetch;
  const partial = `${args.file}.partial`;
  await mkdir(dirname(args.file), { recursive: true });
  try {
    const response = await doFetch(args.url);
    if (!response.ok) {
      throw new CliError(statusMessage(response.status));
    }
    await writeBody(response, partial);
    const { size } = await stat(partial);
    await rename(partial, args.file);
    return { bytes: size };
  } catch (error) {
    await rm(partial, { force: true });
    if (error instanceof CliError) {
      throw error;
    }
    const reason = error instanceof Error ? error.message : String(error);
    throw new CliError(`The download failed: ${reason}`);
  }
}

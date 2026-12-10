import { readFile, stat } from 'node:fs/promises';
import { basename, extname } from 'node:path';

import { CliError } from '../output/errors';

export type FileToolCaller = (name: string, args: Record<string, unknown>) => Promise<unknown>;

interface UploadGrant {
  fileRef: string;
  uploadUrl: string;
  headers: Record<string, string>;
}

const MIME_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.yaml': 'application/yaml',
  '.yml': 'application/yaml',
  '.gz': 'application/gzip',
  '.tgz': 'application/gzip',
  '.tar': 'application/x-tar',
  '.zip': 'application/zip',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

export function mimeTypeOf(fileName: string): string {
  return MIME_TYPES[extname(fileName).toLowerCase()] ?? 'application/octet-stream';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function refusalMessages(answer: Record<string, unknown>): string {
  const errors = Array.isArray(answer['errors']) ? answer['errors'] : [];
  const messages = errors
    .filter(isRecord)
    .map((error) => String(error['message'] ?? ''))
    .filter((message) => message !== '');
  return messages.length > 0 ? messages.join('; ') : 'no reason given';
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every((item) => typeof item === 'string');
}

function grantOf(answer: unknown, fileName: string): UploadGrant {
  if (isRecord(answer) && answer['valid'] === false) {
    throw new CliError(`The upload of ${fileName} was refused: ${refusalMessages(answer)}`);
  }
  if (
    !isRecord(answer) ||
    typeof answer['fileRef'] !== 'string' ||
    typeof answer['uploadUrl'] !== 'string' ||
    !isStringRecord(answer['headers'])
  ) {
    throw new CliError(`The server did not grant an upload for ${fileName}.`);
  }
  return { fileRef: answer['fileRef'], uploadUrl: answer['uploadUrl'], headers: answer['headers'] };
}

async function sizeOf(path: string): Promise<number> {
  try {
    const info = await stat(path);
    if (info.isFile()) {
      return info.size;
    }
  } catch {
    throw new CliError(`${path} does not exist.`);
  }
  throw new CliError(`${path} is not a file.`);
}

/** Stages a local file through `request_file_upload` and returns its `fileRef`. */
export async function stageFile(args: {
  path: string;
  call: FileToolCaller;
  fetch?: typeof fetch;
}): Promise<string> {
  const doFetch = args.fetch ?? fetch;
  const size = await sizeOf(args.path);
  const fileName = basename(args.path);
  const answer = await args.call('request_file_upload', {
    fileName,
    mimeType: mimeTypeOf(fileName),
    size,
  });
  const grant = grantOf(answer, fileName);
  const bytes = new Uint8Array(await readFile(args.path));
  let response: Response;
  try {
    response = await doFetch(grant.uploadUrl, {
      method: 'PUT',
      headers: grant.headers,
      body: bytes,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new CliError(`The upload of ${fileName} failed: ${reason}`);
  }
  if (!response.ok) {
    throw new CliError(`The upload of ${fileName} failed with status ${response.status}.`);
  }
  return grant.fileRef;
}

import { CliError } from '../output/errors';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export interface HttpAnswer {
  status: number;
  /** The parsed JSON body; null when the body is empty or not JSON. */
  body: unknown;
}

function parseBody(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** One request whose network failure becomes a `CliError` naming what could not be reached. */
export async function send(args: {
  fetch: typeof fetch;
  url: string;
  init: RequestInit;
  what: string;
}): Promise<HttpAnswer> {
  let response: Response;
  let text: string;

  try {
    response = await args.fetch(args.url, args.init);
    text = await response.text();
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new CliError(`Could not reach the ${args.what} at ${args.url}: ${reason}`);
  }

  return { status: response.status, body: parseBody(text) };
}

export function stringField(body: unknown, field: string): string | null {
  if (!isRecord(body)) {
    return null;
  }

  const value = body[field];
  return typeof value === 'string' && value !== '' ? value : null;
}

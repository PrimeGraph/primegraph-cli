import { CliError } from '../output/errors';

export const DEFAULT_MCP_URL = 'https://mcp.primegraph.ai';

export const MCP_URL_VARIABLE = 'PRIMEGRAPH_MCP_URL';

const MCP_PATH = '/mcp';

/**
 * The server the CLI talks to, as an origin with an optional path prefix and no trailing slash.
 * The override may name the server or its MCP endpoint; both resolve to the same host.
 */
export function resolveHost(env: NodeJS.ProcessEnv): string {
  const override = env[MCP_URL_VARIABLE]?.trim();

  if (!override) {
    return DEFAULT_MCP_URL;
  }

  let url: URL;
  try {
    url = new URL(override);
  } catch {
    throw new CliError(`${MCP_URL_VARIABLE} is not a URL: ${override}`);
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new CliError(`${MCP_URL_VARIABLE} must be an http or https URL: ${override}`);
  }

  let path = url.pathname.replace(/\/+$/u, '');
  if (path.endsWith(MCP_PATH)) {
    path = path.slice(0, -MCP_PATH.length);
  }

  return `${url.origin}${path}`;
}

export function mcpEndpoint(host: string): string {
  return `${host}${MCP_PATH}`;
}

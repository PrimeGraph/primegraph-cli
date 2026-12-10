import { describe, expect, it } from 'vitest';

import { DEFAULT_MCP_URL, mcpEndpoint, resolveHost } from './host';

describe('resolveHost', () => {
  it('is the production server by default', () => {
    expect(resolveHost({})).toBe('https://mcp.primegraph.ai');
    expect(resolveHost({ PRIMEGRAPH_MCP_URL: '  ' })).toBe(DEFAULT_MCP_URL);
  });

  it('takes any host from the environment', () => {
    expect(resolveHost({ PRIMEGRAPH_MCP_URL: 'https://dev-mcp.primegraph.ai' })).toBe(
      'https://dev-mcp.primegraph.ai',
    );
  });

  it('accepts the MCP endpoint itself and trailing slashes', () => {
    expect(resolveHost({ PRIMEGRAPH_MCP_URL: 'http://localhost:8080/mcp/' })).toBe(
      'http://localhost:8080',
    );
    expect(resolveHost({ PRIMEGRAPH_MCP_URL: 'https://example.com/base/' })).toBe(
      'https://example.com/base',
    );
  });

  it('refuses what is not an http URL', () => {
    expect(() => resolveHost({ PRIMEGRAPH_MCP_URL: 'not a url' })).toThrow(/is not a URL/u);
    expect(() => resolveHost({ PRIMEGRAPH_MCP_URL: 'ftp://example.com' })).toThrow(/http/u);
  });
});

describe('mcpEndpoint', () => {
  it('appends the MCP path', () => {
    expect(mcpEndpoint('https://mcp.primegraph.ai')).toBe('https://mcp.primegraph.ai/mcp');
  });
});

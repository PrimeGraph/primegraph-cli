import { describe, expect, it } from 'vitest';

import { codeChallengeOf, createCodeVerifier, createState } from './pkce';

describe('pkce', () => {
  it('derives the S256 challenge of the RFC 7636 appendix B vector', () => {
    expect(codeChallengeOf('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });

  it('creates a verifier of 43 unreserved characters, different each time', () => {
    const first = createCodeVerifier();
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(createCodeVerifier()).not.toBe(first);
  });

  it('creates an unguessable state', () => {
    expect(createState()).toMatch(/^[A-Za-z0-9_-]{22,}$/u);
    expect(createState()).not.toBe(createState());
  });
});

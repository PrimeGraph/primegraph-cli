import { describe, expect, it } from 'vitest';

import { callbackPage } from './callback-page';

describe('callbackPage', () => {
  it('tells a signed-in user to return to the terminal', () => {
    const html = callbackPage('signed-in');
    expect(html).toContain('<h1>Signed in</h1>');
    expect(html).toContain('The PrimeGraph CLI is signed in.');
    expect(html).toContain('You can close this tab and return to the terminal.');
    expect(html).toContain('class="note ok"');
  });

  it('marks a failure as an error', () => {
    expect(callbackPage('failed')).toContain('class="note error"');
    expect(callbackPage('failed')).toContain('<h1>Sign-in failed</h1>');
    expect(callbackPage('not-found')).toContain('<h1>Not found</h1>');
  });

  it('loads nothing from the network', () => {
    for (const kind of ['signed-in', 'failed', 'not-found'] as const) {
      expect(callbackPage(kind)).not.toMatch(/https?:|src=|href=|@import|url\(/u);
    }
  });

  it('takes the one-time code out of the address bar', () => {
    expect(callbackPage('signed-in')).toContain('history.replaceState');
  });
});

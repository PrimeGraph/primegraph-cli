import { describe, expect, it } from 'vitest';

import { render } from './render';

describe('render', () => {
  const value = { name: 'Shop', tags: ['a', 'b'], logo: null };

  it('prints JSON with two-space indentation', () => {
    expect(render(value, 'json')).toBe(JSON.stringify(value, null, 2));
  });

  it('prints YAML without a trailing newline', () => {
    expect(render(value, 'yaml')).toBe('name: Shop\ntags:\n  - a\n  - b\nlogo: null');
  });

  it('keeps a long string on one line', () => {
    const text = 'word '.repeat(60).trim();
    expect(render({ text }, 'yaml')).toBe(`text: ${text}`);
  });
});

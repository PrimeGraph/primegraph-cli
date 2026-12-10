import { describe, expect, it } from 'vitest';

import { flagNameOf } from './flags';

describe('flagNameOf', () => {
  it('names the scope ids by what they point at', () => {
    expect(flagNameOf('projectId')).toBe('project');
    expect(flagNameOf('entityId')).toBe('graph');
    expect(flagNameOf('versionId')).toBe('version');
  });

  it('kebab-cases every other parameter', () => {
    expect(flagNameOf('graphKind')).toBe('graph-kind');
    expect(flagNameOf('name')).toBe('name');
    expect(flagNameOf('appleTouchIcon')).toBe('apple-touch-icon');
    expect(flagNameOf('nodeIds')).toBe('node-ids');
  });

  it('moves a parameter off a flag every command already owns', () => {
    expect(flagNameOf('input')).toBe('input-value');
    expect(flagNameOf('format')).toBe('format-value');
    expect(flagNameOf('help')).toBe('help-value');
    expect(flagNameOf('out')).toBe('out-value');
  });
});

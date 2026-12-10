import { describe, expect, it } from 'vitest';

import { configDir } from './paths';

describe('configDir', () => {
  it('is under APPDATA on Windows', () => {
    expect(
      configDir({
        env: { APPDATA: 'C:\\Users\\Zoë\\AppData\\Roaming' },
        platform: 'win32',
        home: 'C:\\Users\\Zoë',
      }),
    ).toBe('C:\\Users\\Zoë\\AppData\\Roaming\\primegraph');
  });

  it('falls back to the roaming folder of the home directory on Windows', () => {
    expect(configDir({ env: {}, platform: 'win32', home: 'C:\\Users\\me' })).toBe(
      'C:\\Users\\me\\AppData\\Roaming\\primegraph',
    );
  });

  it('follows XDG_CONFIG_HOME when it is set', () => {
    expect(
      configDir({ env: { XDG_CONFIG_HOME: '/xdg' }, platform: 'linux', home: '/home/me' }),
    ).toBe('/xdg/primegraph');
  });

  it('is ~/.config/primegraph otherwise', () => {
    expect(configDir({ env: {}, platform: 'darwin', home: '/Users/me' })).toBe(
      '/Users/me/.config/primegraph',
    );
  });

  it('is the explicit directory when one is given', () => {
    expect(
      configDir({ env: { PRIMEGRAPH_CONFIG_DIR: '/tmp/x' }, platform: 'linux', home: '/h' }),
    ).toBe('/tmp/x');
  });
});

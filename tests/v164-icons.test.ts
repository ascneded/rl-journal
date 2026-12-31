// 1.64: three icons to choose from (or your own picture), used for the window, the tray, shortcuts and the Linux menu.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const root = path.join(__dirname, '..');
const env = vi.hoisted(() => ({ data: '' }));
vi.mock('../src/main/log', () => ({ log: () => undefined }));
vi.mock('electron', () => ({
  app: { getPath: () => env.data, isPackaged: false, getAppPath: () => path.join(__dirname, '..') },
  shell: {},
  nativeImage: (() => {
    const image = (ok: boolean): any => ({ isEmpty: () => !ok, getSize: () => ({ width: 512, height: 512 }), resize: () => image(ok), crop: () => image(ok), toPNG: () => Buffer.from('picture'), toDataURL: () => 'data:image/png;base64,AAAA' });
    return { createEmpty: () => image(false), createFromPath: (p: string) => image(existsSync(p)), createFromDataURL: (u: string) => image(u.startsWith('data:image/png')) };
  })(),
}));

import { menuIconName } from '../src/main/linux';
import { APP_ICONS, DEFAULT_ICON, isIconChoice } from '../src/shared/icons';

describe('the app icons', () => {
  let icon: typeof import('../src/main/appIcon');
  beforeEach(async () => {
    env.data = mkdtempSync(path.join(tmpdir(), 'rlj-icons-'));
    vi.resetModules(); // the app reads the choice once
    icon = await import('../src/main/appIcon');
  });
  afterEach(() => rmSync(env.data, { recursive: true, force: true }));

  it('are all there as 512 px pictures, and the red blade is what the installer uses', () => {
    expect(APP_ICONS.map((i) => i.id)).toEqual(['blade', 'comet', 'sunset']);
    for (const i of APP_ICONS) {
      const png = readFileSync(path.join(root, 'assets', i.png));
      expect([i.id, png.subarray(1, 4).toString(), png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([i.id, 'PNG', 512, 512]);
    }
    expect(DEFAULT_ICON).toBe('blade');
    expect(['blade', 'custom', 'nope', 3].map(isIconChoice)).toEqual([true, true, false, false]);
  });

  it('stay chosen, and your own picture is kept', async () => {
    expect(icon.iconChoice()).toBe('blade');
    expect(await icon.chooseIcon('custom')).toBeFalsy(); // no picture yet
    expect(await icon.chooseIcon('sunset')).toBeTruthy();
    expect([icon.iconChoice(), path.basename(icon.iconPath()!)]).toEqual(['sunset', 'icon-sunset.png']);
    await icon.setCustomIcon('data:image/png;base64,AAAA');
    expect(icon.iconChoice()).toBe('custom');
    await icon.chooseIcon('comet');
    expect(icon.iconState()).toMatchObject({ choice: 'comet', custom: expect.stringContaining('data:image/png') });
    await icon.chooseIcon('custom');
    expect(icon.iconChoice()).toBe('custom');
  });

  it('a picture picked before 1.64 stays in use', () => {
    writeFileSync(path.join(env.data, 'app-icon.png'), 'x');
    expect(icon.iconChoice()).toBe('custom');
  });

  it('have their own name in the Linux menu (desktops keep the old picture of a name)', () => {
    const names = [menuIconName('blade', Buffer.from('a')), menuIconName('comet', Buffer.from('b')), menuIconName('custom', Buffer.from('c')), menuIconName('custom', Buffer.from('d'))];
    expect(names.slice(0, 2)).toEqual(['rl-journal', 'rl-journal-comet']);
    expect(new Set(names).size).toBe(4);
  });
});

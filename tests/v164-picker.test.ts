// 1.64: the windows over the game (maps, routines): the game gets the focus back, and only one is open at a time.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const calls: string[] = [];
const registered = new Map<string, () => void>();
vi.mock('electron', () => {
  class BrowserWindow {
    private on_: Record<string, () => void> = {};
    webContents = { once: (_e: string, f: () => void) => f(), on: () => undefined, send: () => undefined, setWindowOpenHandler: () => undefined };
    constructor(private o: { title: string }) {}
    on(e: string, f: () => void) { this.on_[e] = f; }
    isDestroyed() { return false; }
    setVisibleOnAllWorkspaces() {}
    setAlwaysOnTop() {}
    setBounds() {}
    getBounds() { return { x: 40, y: 150, width: 420, height: 600 }; }
    show() { calls.push(`show ${this.o.title}`); }
    showInactive() { calls.push(`show ${this.o.title}`); }
    focus() {}
    moveTop() {}
    // Windows tells it lost the focus as soon as another window gets it.
    getNativeWindowHandle() { return Buffer.alloc(8); }
    hide() { calls.push(`hide ${this.o.title}`); }
    blur() { this.on_.blur?.(); }
  }
  const area = { bounds: { x: 0, y: 0, width: 1600, height: 900 } };
  return {
    app: { isReady: () => false },
    BrowserWindow,
    screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: () => area, getDisplayMatching: () => area },
    globalShortcut: {
      isRegistered: (k: string) => registered.has(k),
      register: (k: string, f: () => void) => (registered.set(k, f), true),
      unregister: (k: string) => registered.delete(k),
    },
  };
});
const { GamePicker } = await import('../src/main/gamePicker');

function pair(keepGameFocus: boolean) {
  const make = (name: string, other: () => InstanceType<typeof GamePicker>): InstanceType<typeof GamePicker> =>
    new GamePicker({
      name,
      title: name,
      keys: ['Up', 'Down', 'Enter', 'Escape'],
      preload: '',
      load: () => undefined,
      positionFile: join(tmpdir(), 'rlj-no-such-file.json'),
      keepGameFocus,
      onOpening: () => other().hide(),
      rememberFront: () => (calls.push(`remember for ${name}`), () => void calls.push(`focus back from ${name}`)),
      onToggle: (open) => void calls.push(`${name} ${open ? 'open' : 'closed'}`),
    });
  const maps: InstanceType<typeof GamePicker> = make('maps', () => routines);
  const routines: InstanceType<typeof GamePicker> = make('routines', () => maps);
  return { maps, routines };
}

describe('the windows over the game', () => {
  beforeEach(() => {
    calls.length = 0;
    registered.clear();
  });

  it('gives the focus back before it hides, once', () => {
    const { routines } = pair(false);
    routines.toggle();
    routines.toggle();
    routines.hide();
    expect(calls).toEqual(['remember for routines', 'show routines', 'routines open', 'focus back from routines', 'hide routines', 'routines closed']);
  });

  it('closes the other one first, so the game is what it remembers', () => {
    const { maps, routines } = pair(false);
    maps.toggle();
    calls.length = 0;
    routines.toggle();
    expect(maps.isOpen()).toBe(false);
    expect(calls.slice(0, 4)).toEqual(['focus back from maps', 'hide maps', 'maps closed', 'remember for routines']);
  });

  it('has its keys when it takes over from the other one (Linux)', () => {
    const { maps, routines } = pair(true);
    maps.toggle();
    routines.toggle();
    expect([...registered.keys()].sort()).toEqual(['Down', 'Enter', 'Escape', 'Up']);
    routines.toggle();
    expect(registered.size).toBe(0);
  });
});

// 1.54.2: the Free Play question doesn't open over a game in real full screen (that took the player out of it).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock('../src/main/log', () => ({ log: () => undefined }));
vi.mock('electron', () => ({
  screen: { getPrimaryDisplay: () => ({ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }) },
  BrowserWindow: class {
    visible = false;
    webContents = { send: () => undefined, once: () => undefined, on: () => undefined, setWindowOpenHandler: () => undefined };
    on() {}
    setAlwaysOnTop() {}
    setVisibleOnAllWorkspaces() {}
    setResizable() {}
    setBounds() {}
    getSize() {
      return [372, 92];
    }
    isDestroyed() {
      return false;
    }
    isVisible() {
      return this.visible;
    }
    showInactive() {
      this.visible = true;
      fake.calls.push('show');
    }
    hide() {
      this.visible = false;
      fake.calls.push('hide');
    }
    destroy() {}
    moveTop() {}
  },
}));
vi.mock('node:child_process', async (real) => ({
  ...(await real<typeof import('node:child_process')>()),
  execFile: (_f: string, _a: string[], _o: unknown, cb: (e: null, out: string) => void) => cb(null, '"RocketLeague.exe"'),
}));

import { OverlayManager, type GameScreen } from '../src/main/overlay';
import { FreeplayWatch, OFFER_AFTER_MS, OFFER_SHOWN_MS } from '../src/renderer/lib/maps';

describe('the Free Play question over the game', () => {
  let timer: any;
  let screenNow: GameScreen;
  let focused: boolean;
  let waiting: boolean[];
  let overlay: OverlayManager;
  const ask = { id: 'freeplay-1', kind: 'freeplay' as const, title: '', tone: 'ask' as const, accept: 'Track it' };
  beforeEach(() => {
    vi.useFakeTimers();
    fake.calls.length = 0;
    timer = null;
    focused = false;
    waiting = [];
    screenNow = 'fullscreen';
    overlay = new OverlayManager({ preload: '', load: () => undefined, mainWindowFocused: () => focused, gameConnected: () => true, gameScreen: () => screenNow, onWaiting: (w) => waiting.push(w), pickerOpen: () => false, getTimer: () => timer, hint: () => '' });
  });
  afterEach(() => {
    overlay.destroy();
    vi.useRealTimers();
  });

  it('never opens in full screen, but can be answered', () => {
    overlay.setPrompt(ask);
    vi.advanceTimersByTime(60_000);
    expect(fake.calls).toEqual([]);
    expect(waiting).toEqual([true]);
    expect(overlay.asks()).toBe(true);
    overlay.setPrompt(null);
    expect(waiting).toEqual([true, false]);
  });

  it('does not open on the way back into the game, and keeps waiting while the app is in front', () => {
    overlay.setPrompt(ask);
    focused = true;
    screenNow = 'away';
    overlay.update();
    vi.advanceTimersByTime(20_000);
    focused = false;
    screenNow = 'front';
    overlay.update();
    vi.advanceTimersByTime(500);
    screenNow = 'fullscreen';
    vi.advanceTimersByTime(20_000);
    expect(fake.calls).toEqual([]);
    expect(waiting).toEqual([true]);
  });

  it('opens over a borderless game, and at once where it cannot tell', () => {
    screenNow = 'front';
    overlay.setPrompt(ask);
    vi.advanceTimersByTime(3000);
    expect(fake.calls).toEqual(['show']);
    expect(waiting).toEqual([true, false]);
    overlay.setPrompt(null);
    vi.advanceTimersByTime(5000);
    screenNow = null;
    overlay.setPrompt({ ...ask, id: 'freeplay-2' });
    expect(fake.calls).toEqual(['show', 'hide', 'show']);
  });

  it('its stopwatch does not open in full screen either; other timers are as before', () => {
    timer = { id: '1', follows: 'freeplay' };
    overlay.update();
    vi.advanceTimersByTime(10_000);
    expect(fake.calls).toEqual([]);
    timer = { id: '2' };
    overlay.update();
    expect(fake.calls).toEqual(['show']);
  });

  it('is not given up while it waits', () => {
    const w = new FreeplayWatch();
    const on = { inFreeplay: true, busy: false, enabled: true };
    w.tick(on, 0);
    const end = OFFER_AFTER_MS + 10 * OFFER_SHOWN_MS;
    for (let t = OFFER_AFTER_MS; t <= end; t += 1000) expect(w.tick({ ...on, waiting: true }, t)).toBe(true);
    expect(w.tick(on, end + OFFER_SHOWN_MS - 1000)).toBe(true);
    expect(w.tick(on, end + OFFER_SHOWN_MS)).toBe(false);
  });
});

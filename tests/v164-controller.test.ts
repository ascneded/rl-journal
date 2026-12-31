// 1.64: the controller in the routines over the game, holding a button to answer a question, and one press never doing two things.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as any).window = { rlj: {} };
});

import { ANSWER_HOLD_MS, FreshPresses, leftStick, PadAnswer, PadNav, type XboxInfo } from '../src/shared/pad';
import { XboxReader, type XInputState } from '../src/main/xinput';
import { createDefaultData } from '../src/renderer/lib/journal';

const set = (...b: number[]) => new Set(b);

describe('answering a question', () => {
  const combos = { pause: [9], finish: [8], skip: [9, 12] };
  it('takes a hold, not a press (Options is also the game’s own menu button)', () => {
    const a = new PadAnswer();
    expect(a.frame(set(9), combos, 0)).toBeNull();
    expect(a.frame(set(9), combos, ANSWER_HOLD_MS - 50)).toBeNull();
    expect(a.frame(set(), combos, ANSWER_HOLD_MS - 20)).toBe('pause');
    expect(a.frame(set(8), combos, 5000)).toBeNull();
    expect(a.frame(set(8), combos, 5000 + ANSWER_HOLD_MS)).toBe(false);
    // Still held: answered once, and letting go does nothing.
    expect(a.frame(set(8), combos, 9000)).toBeNull();
    expect(a.frame(set(), combos, 9100)).toBeNull();
    expect(a.frame(set(9), combos, 10_000)).toBeNull();
    expect(a.frame(set(9), combos, 10_000 + ANSWER_HOLD_MS)).toBe(true);
  });

  it('is not part of a bigger shortcut', () => {
    const a = new PadAnswer();
    a.frame(set(9), combos, 0);
    expect(a.frame(set(9, 12), combos, 100)).toBeNull();
    expect(a.frame(set(9), combos, 2000)).toBeNull();
    expect(a.frame(set(), combos, 2100)).toBeNull();
  });
});

describe('moving through the list', () => {
  it('once per press, and on while it is held', () => {
    const n = new PadNav();
    expect(n.frame(set(13), 0, 0)).toEqual(['Down']);
    expect(n.frame(set(13), 0, 200)).toEqual([]);
    expect(n.frame(set(13), 0, 400)).toEqual(['Down']);
    expect(n.frame(set(13), 0, 450)).toEqual([]);
    expect(n.frame(set(13), 0, 520)).toEqual(['Down']);
    expect(n.frame(set(), 0, 540)).toEqual([]);
    expect(n.frame(set(), -1, 560)).toEqual(['Up']);
    expect(n.frame(set(0), 0, 600)).toEqual(['Enter']);
    expect(n.frame(set(0), 0, 5000)).toEqual([]);
    expect(n.frame(set(1), 0, 5020)).toEqual(['Escape']);
  });

  it('with the left stick, on every kind of controller', () => {
    expect([[0, -1], [0, 0.9], [0.9, 0.3], [0, 0]].map((axes) => leftStick([null, { axes }]))).toEqual([-1, 1, 0, 0]);
    vi.useFakeTimers();
    try {
      let now: XInputState = null;
      const infos: XboxInfo[] = [];
      const reader = new XboxReader((i) => infos.push(i), () => undefined, (slot) => (slot === 0 ? now : null));
      now = { buttons: 0, left: 0, right: 0, stickY: 30000 };
      reader.start();
      vi.advanceTimersByTime(50);
      expect(infos.at(-1)).toEqual({ count: 1, held: [], stick: -1 });
      now = { buttons: 0, left: 0, right: 0, stickY: -30000 };
      vi.advanceTimersByTime(50);
      expect(infos.at(-1)).toMatchObject({ stick: 1 });
      now = { buttons: 0, left: 0, right: 0, stickY: 2000 };
      vi.advanceTimersByTime(50);
      expect(infos.at(-1)).toEqual({ count: 1, held: [] });
      reader.stop();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('one press', () => {
  it('counts for nothing after a change until it is let go', () => {
    const f = new FreshPresses();
    expect([...f.frame(set(9), 0)]).toEqual([9]);
    f.restart(20);
    expect([...f.frame(set(), 40)]).toEqual([]); // not read yet
    expect([...f.frame(set(9), 60)]).toEqual([]);
    expect([...f.frame(set(9), 1000)]).toEqual([]);
    expect([...f.frame(set(), 1020)]).toEqual([]);
    expect([...f.frame(set(9), 1040)]).toEqual([9]);
  });
});

describe('in the app window', () => {
  let pads: any[];
  let store: typeof import('../src/renderer/store').useStore;
  let calls: string[];
  let around: (on: boolean) => void;
  let open: (on: boolean) => void;
  const hold = (...held: number[]) => {
    const buttons = Array.from({ length: 18 }, (_, i) => ({ pressed: held.includes(i), value: held.includes(i) ? 1 : 0 }));
    pads = [{ id: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', mapping: 'standard', connected: true, buttons, axes: [0, 0, 0, 0] }];
  };
  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers();
    pads = [];
    calls = [];
    vi.stubGlobal('navigator', { getGamepads: () => pads });
    Object.assign((globalThis as any).window, {
      addEventListener: () => undefined,
      setInterval: globalThis.setInterval.bind(globalThis),
      clearInterval: globalThis.clearInterval.bind(globalThis),
      rlj: {
        padSeen: () => undefined,
        padExtra: () => undefined,
        padXbox: () => undefined,
        onPadExtra: () => undefined,
        onPadXbox: () => undefined,
        padPress: (a: string) => calls.push(a),
        padAnswer: (yes: boolean) => calls.push(yes ? 'yes' : 'no'),
        routinesKey: (k: string) => calls.push(k),
        onGameAround: (cb: typeof around) => (around = cb),
        onRoutinesOpen: (cb: typeof open) => (open = cb),
      },
    });
    ({ useStore: store } = await import('../src/renderer/store'));
    const data = createDefaultData();
    data.settings.padPause = [9];
    data.settings.padFinish = [8];
    data.settings.padRoutines = [17];
    store.setState({ data, timer: null, prompt: null });
    (await import('../src/renderer/lib/padRuntime')).startPad();
    hold();
  });
  afterEach(() => {
    open(false);
    around(false);
    store.setState({ timer: null, prompt: null });
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  const wait = (ms = 60) => vi.advanceTimersByTime(ms);

  it('opens the routines while the game is open, and then moves in them', () => {
    hold(17);
    wait();
    expect(calls).toEqual([]);
    hold();
    around(true);
    wait();
    hold(17);
    wait();
    expect(calls).toEqual(['routines']);
    // It opened: the same press doesn't close it again, and pause is off.
    open(true);
    wait(400);
    expect(calls).toEqual(['routines']);
    hold();
    wait();
    hold(13);
    wait();
    hold();
    wait();
    hold(9);
    wait();
    hold(0);
    wait();
    expect(calls).toEqual(['routines', 'Down', 'Enter']);
    // A timer started and it closed, with the button still down.
    store.setState({ timer: { id: 't' } as any });
    open(false);
    wait(400);
    hold();
    wait();
    hold(17);
    wait();
    expect(calls).toEqual(['routines', 'Down', 'Enter', 'routines']);
  });

  it('the hold that says yes doesn’t pause the timer it started', () => {
    store.setState({ prompt: { id: 'freeplay-1', kind: 'freeplay', tone: 'ask', title: '', accept: 'Track it' } as any });
    // Opening the game's menu is no answer.
    hold(9);
    wait(100);
    hold();
    wait();
    expect(calls).toEqual([]);
    hold(9);
    wait(800);
    expect(calls).toEqual(['yes']);
    store.setState({ prompt: null });
    wait(40);
    store.setState({ timer: { id: 't' } as any });
    wait(600);
    hold();
    wait(200);
    expect(calls).toEqual(['yes']);
    hold(9);
    wait();
    expect(calls).toEqual(['yes', 'pause']);
  });

  it('a short press still pauses while something is asked during a timer', () => {
    store.setState({ timer: { id: 't' } as any, prompt: { id: 'm', kind: 'map-ask', tone: 'ask', title: '', accept: 'Load' } as any });
    hold(9);
    wait(100);
    hold();
    wait();
    expect(calls).toEqual(['pause']);
  });
});

// 1.52: Xbox-type controllers on Windows (a GameSir in PC mode is one) are read by the main process, because the app
// window only gets their buttons while it's in front. scripts/ci-xbox-check.mjs tries it with a real driver.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { windowsXInput, xinputButtons, XboxReader, type XInputState } from '../src/main/xinput';
import { PadExtraReader, type FoundPad, type PadIo, type PcMode } from '../src/main/padExtra';
import { PAD_EXTRA, buttonLabel, type PadExtraInfo, type XboxInfo } from '../src/shared/pad';

vi.hoisted(() => {
  (globalThis as any).window ??= { addEventListener: () => undefined };
});

describe('the buttons', () => {
  it('get the numbers the browser gives them', () => {
    const names = (buttons: number, left = 0, right = 0) => xinputButtons({ buttons, left, right }).map((b) => buttonLabel(b, 'xbox'));
    expect(names(0xf000)).toEqual(['A', 'B', 'X', 'Y']);
    expect(names(0x0300)).toEqual(['LB', 'RB']);
    expect(names(0x0030)).toEqual(['View', 'Menu']);
    expect(names(0x00c0)).toEqual(['LS', 'RS']);
    expect(names(0x000f)).toEqual(['D-pad up', 'D-pad down', 'D-pad left', 'D-pad right']);
    expect(names(0x0400)).toEqual(['Xbox']);
    expect(names(0, 127, 128)).toEqual(['RT']);
    expect(names(0)).toEqual([]);
  });
});

describe('reading', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const setup = () => {
    const slots: XInputState[] = [null, null, null, null];
    const infos: XboxInfo[] = [];
    const asked = [0, 0, 0, 0];
    const reader = new XboxReader((i) => infos.push(i), () => undefined, (slot) => (asked[slot]++, slots[slot]));
    return { slots, infos, asked, reader, now: () => infos[infos.length - 1] };
  };
  const pad = (buttons = 0) => ({ buttons, left: 0, right: 0 });

  it('tells every press once, from any controller, and stops when it is not needed', () => {
    const { slots, infos, asked, reader, now } = setup();
    slots[1] = pad();
    reader.start();
    expect(now()).toEqual({ count: 1, held: [] });
    const quiet = infos.length;
    vi.advanceTimersByTime(500);
    expect(infos).toHaveLength(quiet);
    slots[1] = pad(0x2000);
    vi.advanceTimersByTime(20);
    expect(now()).toEqual({ count: 1, held: [1] });
    slots[1] = pad();
    vi.advanceTimersByTime(20);
    expect(now().held).toEqual([]);
    reader.stop();
    expect(now()).toEqual({ count: 0, held: [] });
    const n = asked[1];
    vi.advanceTimersByTime(5000);
    expect(asked[1]).toBe(n);
  });

  it('finds one plugged in later, lets go of one that is gone, and rarely asks about empty slots', () => {
    const { slots, asked, reader, now } = setup();
    reader.start();
    vi.advanceTimersByTime(1000);
    expect(asked[0]).toBeLessThan(3);
    slots[0] = pad(0x1000);
    vi.advanceTimersByTime(2100);
    expect(now()).toEqual({ count: 1, held: [0] });
    slots[0] = null;
    vi.advanceTimersByTime(20);
    expect(now()).toEqual({ count: 0, held: [] });
    reader.stop();
  });
});

describe('in the app window', () => {
  it('counts a press once, whether the window sees the controller as well or not', async () => {
    vi.useFakeTimers();
    let pads: any[] = [];
    let tell: (i: XboxInfo) => void = () => undefined;
    const pressed: string[] = [];
    const asked: boolean[] = [];
    vi.stubGlobal('navigator', { getGamepads: () => pads });
    Object.assign((globalThis as any).window, {
      addEventListener: () => undefined,
      setInterval: globalThis.setInterval.bind(globalThis),
      clearInterval: globalThis.clearInterval.bind(globalThis),
      rlj: { padSeen: () => undefined, padPress: (a: string) => pressed.push(a), padExtra: () => undefined, padXbox: (on: boolean) => asked.push(on), onPadExtra: () => undefined, onPadXbox: (cb: typeof tell) => (tell = cb) },
    });
    try {
      const { useStore } = await import('../src/renderer/store');
      const { startPad } = await import('../src/renderer/lib/padRuntime');
      const { createDefaultData } = await import('../src/renderer/lib/journal');
      const data = createDefaultData();
      data.settings.padPause = [1];
      useStore.setState({ data, timer: null });
      startPad();
      expect(asked).toEqual([]);
      useStore.setState({ timer: { id: 't' } as any });
      expect(asked).toEqual([true]);
      const pad = (id: string, ...held: number[]) => ({ id, mapping: 'standard', connected: true, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: held.includes(i), value: held.includes(i) ? 1 : 0 })) });
      const xbox = 'Xbox 360 Controller for Windows (STANDARD GAMEPAD)';
      // In the game: only the main process gets it.
      tell({ count: 1, held: [1] });
      tell({ count: 1, held: [] });
      expect(pressed).toEqual(['pause']);
      // In front: the window gets the same press a moment later.
      tell({ count: 1, held: [1] });
      tell({ count: 1, held: [] });
      pads = [pad(xbox, 1)];
      vi.advanceTimersByTime(40);
      pads = [pad(xbox)];
      vi.advanceTimersByTime(40);
      expect(pressed).toEqual(['pause', 'pause']);
      // A PlayStation controller next to it still counts, and so does an Xbox one that only the window sees (Linux).
      pads = [pad(xbox), pad('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', 1)];
      vi.advanceTimersByTime(40);
      expect(pressed).toHaveLength(3);
      pads = [];
      vi.advanceTimersByTime(40);
      tell({ count: 0, held: [] });
      pads = [pad(xbox, 1)];
      vi.advanceTimersByTime(40);
      expect(pressed).toHaveLength(4);
      useStore.setState({ timer: null });
      expect(asked).toEqual([true, false]);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});

describe.runIf(process.platform === 'win32')('with the real XInput', () => {
  it('answers for every slot', () => {
    const read = windowsXInput();
    for (let slot = 0; slot < 4; slot++) {
      const s = read(slot);
      if (s) expect(s.buttons).toBeTypeOf('number');
      else expect(s).toBeNull();
    }
  });
});

describe('the Tarantula’s own buttons', () => {
  it('are found when Windows splits the channel in two, and on a Tarantula with an unknown number', () => {
    vi.useFakeTimers();
    try {
      const report = Buffer.alloc(64);
      report[0] = 0x12;
      report[61] = 0x02;
      const [IN, OUT] = [1, 2];
      const wrote: number[] = [];
      const devices: [string, number, string][] = [['in', 0x1234, 'GameSir Tarantula Pro 8K'], ['out', 0x1234, 'GameSir Tarantula Pro 8K'], ['other', 0x1053, 'GameSir Cyclone 2']];
      const io: PadIo = {
        find: (pcMode: PcMode) => devices.map(([name, product, label]): FoundPad => ({ name, product, pcMode: pcMode(product, label) })),
        open: (name) => (name === 'in' ? IN : OUT),
        read: (fd, buffer) => (fd === IN ? report.copy(buffer) : 0),
        write: (fd, _data, done) => (wrote.push(fd), done()),
        close: () => undefined,
        describe: () => ['1234: fff0 64/0', '1234: fff0 0/64'],
      };
      const infos: PadExtraInfo[] = [];
      const log: unknown[][] = [];
      const reader = new PadExtraReader((i) => infos.push(i), (...a) => log.push(a), io);
      reader.start();
      vi.advanceTimersByTime(30);
      expect(infos[infos.length - 1]).toEqual({ state: 'open', held: [PAD_EXTRA.C2] });
      expect(wrote).toContain(OUT);
      expect(JSON.stringify(log)).toContain('1234: fff0 0/64');
      reader.stop();
    } finally {
      vi.useRealTimers();
    }
  });
});

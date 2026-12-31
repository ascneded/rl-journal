// Windows: Xbox-type controllers (also a GameSir in PC mode), read through XInput. The app window can't do this itself:
// its browser engine gets these controllers from Windows.Gaming.Input, which goes quiet as soon as another window is in
// front, so in the game no shortcut ever arrived. PlayStation controllers come in another way and always worked.
// XInput only knows game controllers (never the keyboard) and is asked only while a shortcut can be used or is recorded.

import { STICK_AT, type Stick, type XboxInfo } from '../shared/pad';

/** One controller: its buttons and left stick (up = positive) as XInput gives them, or null when nothing is connected there. */
export type XInputState = { buttons: number; left: number; right: number; stickY?: number } | null;
export type XInputRead = (slot: number) => XInputState;

/** XInput's button bits, by the number each button has in the browser's standard layout (src/shared/pad.ts). */
const BITS: ReadonlyArray<readonly [bit: number, button: number]> = [
  [0x1000, 0], // A
  [0x2000, 1], // B
  [0x4000, 2], // X
  [0x8000, 3], // Y
  [0x0100, 4], // LB
  [0x0200, 5], // RB
  [0x0020, 8], // View
  [0x0010, 9], // Menu
  [0x0040, 10], // LS
  [0x0080, 11], // RS
  [0x0001, 12], // D-pad up
  [0x0002, 13], // down
  [0x0004, 14], // left
  [0x0008, 15], // right
  [0x0400, 16], // Xbox button
];
const [LEFT_TRIGGER, RIGHT_TRIGGER] = [6, 7];

export function xinputButtons(s: NonNullable<XInputState>): number[] {
  const held = BITS.filter(([bit]) => s.buttons & bit).map(([, button]) => button);
  // Triggers count from halfway down, like the browser's.
  if (s.left > 127) held.push(LEFT_TRIGGER);
  if (s.right > 127) held.push(RIGHT_TRIGGER);
  return held.sort((a, b) => a - b);
}

export function windowsXInput(): XInputRead {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const lib = require('koffi').load('xinput1_4.dll');
  const args = ['uint32', '_Out_ uint8*'];
  let get: (slot: number, state: Buffer) => number;
  try {
    get = lib.func(100, 'uint32', args); // the same, with the Xbox button
  } catch {
    get = lib.func('XInputGetState', 'uint32', args);
  }
  const state = Buffer.alloc(16);
  return (slot) => (get(slot, state) === 0 ? { buttons: state.readUInt16LE(4), left: state[6], right: state[7], stickY: state.readInt16LE(10) } : null);
}

const SLOTS = 4;
const TICK_MS = 10;
/** Asking about an empty slot is slow in Windows, so new controllers are only looked for now and then. */
const LOOK_MS = 2000;

export class XboxReader {
  private slots = new Set<number>();
  private held: number[] = [];
  private stick: Stick = 0;
  private timers: NodeJS.Timeout[] = [];
  private logged = 0;

  constructor(
    private onChange: (info: XboxInfo) => void,
    private log: (...args: unknown[]) => void,
    private read: XInputRead,
  ) {}

  info(): XboxInfo {
    return { count: this.slots.size, held: this.held, ...(this.stick ? { stick: this.stick } : {}) };
  }

  start() {
    if (this.timers.length) return this.onChange(this.info()); // asked again (the window was reloaded)
    this.look();
    this.timers = [setInterval(() => this.tick(), TICK_MS), setInterval(() => this.look(), LOOK_MS)];
  }

  stop() {
    this.timers.forEach(clearInterval);
    this.timers = [];
    this.slots.clear();
    this.update([], true);
  }

  look() {
    const before = this.slots.size;
    for (let slot = 0; slot < SLOTS; slot++) if (!this.slots.has(slot) && this.read(slot)) this.slots.add(slot);
    if (this.slots.size > this.logged) this.log('xbox controllers', { count: (this.logged = this.slots.size) });
    this.tick(this.slots.size !== before);
  }

  /** What's held on any of them. */
  tick(changed = false) {
    const held = new Set<number>();
    let stick: Stick = 0;
    for (const slot of [...this.slots]) {
      const s = this.read(slot);
      if (s) {
        xinputButtons(s).forEach((b) => held.add(b));
        const y = (s.stickY ?? 0) / 32767;
        if (Math.abs(y) >= STICK_AT) stick = y > 0 ? -1 : 1;
      } else {
        this.slots.delete(slot);
        changed = true;
      }
    }
    this.update([...held].sort((a, b) => a - b), changed, stick);
  }

  private update(held: number[], changed: boolean, stick: Stick = 0) {
    if (!changed && stick === this.stick && held.join() === this.held.join()) return;
    this.held = held;
    this.stick = stick;
    this.onChange(this.info());
  }
}

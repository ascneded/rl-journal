// The extra buttons of the GameSir Tarantula 8K (L4, R4, C1-C4, T1-T3, M, Share). They aren't part of what Windows and
// Linux see as a gamepad, so the app window never gets them. In PC mode the controller also sends all its buttons on a
// USB channel of its own; that one is read here, only while it's needed: a timer runs and a shortcut uses one of these
// buttons, or a shortcut is being recorded. Nothing is changed on the controller. Linux: hidraw (this file). Windows:
// padExtraWin.ts.
//
// The report's layout and the keep-alive come from the Deadband project (github.com/broroeror/deadband, MIT):
//   every 0.5 s:  0f f2 00 ...  (64 bytes) keeps the reports coming; GameSir's own app does the same
//   report 0x12:  byte 60 = Home 01, Share 02, L4 08, R4 10, M 20; byte 61 = C1-C4 01-08, T1-T3 10-40
// On Linux, reading it needs permission (a udev rule, see PAD_RULE_COMMAND), which Deadband's install also sets up.
import fs from 'node:fs';
import path from 'node:path';
import { PAD_EXTRA, type PadExtraInfo, type PadExtraState } from '../shared/pad';
import { windowsPadIo } from './padExtraWin';

const GAMESIR = 0x3537;
/** The Tarantula 8K in PC mode (10ff: newer units). */
const PC_MODE = [0x103d, 0x10ff];
/** The same controller in its other mode: the channel is there, but never says anything. */
const OTHER_MODE = [0x103c];
const REPORT_SIZE = 64;
const KEEP_ALIVE = Buffer.alloc(REPORT_SIZE);
KEEP_ALIVE.set([0x0f, 0xf2]);

const BITS: ReadonlyArray<readonly [byte: number, mask: number, button: number]> = [
  [60, 0x02, PAD_EXTRA.Share],
  [60, 0x08, PAD_EXTRA.L4],
  [60, 0x10, PAD_EXTRA.R4],
  [60, 0x20, PAD_EXTRA.M],
  [61, 0x01, PAD_EXTRA.C1],
  [61, 0x02, PAD_EXTRA.C2],
  [61, 0x04, PAD_EXTRA.C3],
  [61, 0x08, PAD_EXTRA.C4],
  [61, 0x10, PAD_EXTRA.T1],
  [61, 0x20, PAD_EXTRA.T2],
  [61, 0x40, PAD_EXTRA.T3],
];

/** The extra buttons held in a report, or null for another kind of report. */
export function extraButtons(report: Uint8Array): number[] | null {
  if (report.length < 62 || report[0] !== 0x12) return null;
  return BITS.filter(([byte, mask]) => report[byte] & mask).map(([, , button]) => button);
}

/** Does this HID descriptor have GameSir's own channel (reports 0f / 10 / 12 on a vendor page)? */
export function hasButtonChannel(descriptor: Uint8Array): boolean {
  let vendorPage = false;
  for (let i = 0; i < descriptor.length; ) {
    const head = descriptor[i];
    if (head === 0xfe) {
      i += 3 + (descriptor[i + 1] ?? 0); // long item
      continue;
    }
    const size = [0, 1, 2, 4][head & 3];
    let value = 0;
    for (let b = 0; b < size; b++) value += (descriptor[i + 1 + b] ?? 0) * 2 ** (8 * b);
    if ((head & 0xfc) === 0x04) vendorPage = value >= 0xff00;
    else if ((head & 0xfc) === 0x84 && vendorPage && [0x0f, 0x10, 0x12].includes(value)) return true;
    i += 1 + size;
  }
  return false;
}

/** A Tarantula that's connected: the channel to read, or the controller being in its other mode. */
export interface FoundPad {
  name: string;
  product: number;
  pcMode: boolean;
}

/** Whether a GameSir device is a Tarantula in PC mode, by its product number and what it calls itself. */
export type PcMode = (product: number, name?: string) => boolean;

/** What talks to the controller; replaced in tests. */
export interface PadIo {
  /** GameSir devices: all that aren't in PC mode, and the button channel of those that are. */
  find(pcMode: PcMode): FoundPad[];
  /** GameSir's devices as the system lists them, for the log. */
  describe?(): string[];
  open(name: string): number;
  /** One report, or 0 when there's none waiting. Throws when the controller is gone. */
  read(fd: number, buffer: Buffer): number;
  write(fd: number, data: Buffer, done: () => void): void;
  close(fd: number): void;
}

/** Linux: the devices in /sys/class/hidraw ("hidraw3") and their files ("uevent", "report_descriptor"). */
export function findHidraw(list: () => string[], info: (name: string, file: string) => Buffer): PadIo['find'] {
  return (pcMode) => {
    const out: FoundPad[] = [];
    for (const name of list()) {
      try {
        const uevent = info(name, 'uevent').toString('utf8');
        const id = /^HID_ID=[0-9a-f]+:([0-9a-f]+):([0-9a-f]+)/im.exec(uevent);
        if (!id || parseInt(id[1], 16) !== GAMESIR) continue;
        const product = parseInt(id[2], 16);
        const pc = pcMode(product, /^HID_NAME=(.*)$/m.exec(uevent)?.[1]);
        if (!pc || hasButtonChannel(info(name, 'report_descriptor'))) out.push({ name, product, pcMode: pc });
      } catch {
        // unplugged meanwhile
      }
    }
    return out;
  };
}

const linuxIo: PadIo = {
  find: findHidraw(
    () => {
      try {
        return fs.readdirSync('/sys/class/hidraw');
      } catch {
        return [];
      }
    },
    (name, file) => fs.readFileSync(path.join('/sys/class/hidraw', name, 'device', file)),
  ),
  open: (name) => fs.openSync(path.join('/dev', name), fs.constants.O_RDWR | fs.constants.O_NONBLOCK),
  read: (fd, buffer) => {
    try {
      return fs.readSync(fd, buffer, 0, buffer.length, null);
    } catch (e: any) {
      if (e?.code === 'EAGAIN') return 0;
      throw e;
    }
  },
  // Not the sync version: a controller that hangs would hold up the whole app.
  write: (fd, data, done) => fs.write(fd, data, 0, data.length, null, () => done()),
  close: (fd) => fs.closeSync(fd),
};

/** Also a Tarantula with a number we don't know yet. */
const inPcMode: PcMode = (product, name) => PC_MODE.includes(product) || (!OTHER_MODE.includes(product) && /tarantula/i.test(name ?? ''));

/** Other GameSir controllers don't have these buttons. */
const isTarantula = (p: FoundPad) => p.pcMode || OTHER_MODE.includes(p.product);

/** The Tarantulas connected now. */
export const findExtraPads = (io: PadIo): FoundPad[] => io.find(inPcMode).filter(isTarantula);

/** This computer's way to the controller, or null when there is none. */
export function systemPadIo(log: (...args: unknown[]) => void): PadIo | null {
  try {
    if (process.platform === 'win32') return windowsPadIo();
  } catch (err) {
    log('controller extra buttons unavailable', String((err as Error)?.message ?? err));
  }
  return process.platform === 'linux' ? linuxIo : null;
}

interface OpenPad {
  name: string;
  fd: number;
  /** Buttons in the last report. */
  last: number[];
  spoke: boolean;
  writing: boolean;
  closed: boolean;
}

const TICK_MS = 20;
const LOOK_MS = 2000;
const KEEP_ALIVE_MS = 500;

export class PadExtraReader {
  private pads: OpenPad[] = [];
  private state: PadExtraState = 'off';
  private held: number[] = [];
  private timers: NodeJS.Timeout[] = [];
  private logged = '';
  private buffer = Buffer.alloc(REPORT_SIZE);

  constructor(
    private onChange: (info: PadExtraInfo) => void,
    private log: (...args: unknown[]) => void,
    private io: PadIo,
  ) {}

  info(): PadExtraInfo {
    return { state: this.state, held: this.held };
  }

  start() {
    if (this.timers.length) return this.onChange(this.info()); // asked again (the window was reloaded)
    this.look();
    this.keepAlive();
    this.timers = [setInterval(() => this.tick(), TICK_MS), setInterval(() => this.look(), LOOK_MS), setInterval(() => this.keepAlive(), KEEP_ALIVE_MS)];
  }

  stop() {
    this.timers.forEach(clearInterval);
    this.timers = [];
    this.pads.forEach((p) => this.drop(p));
    this.pads = [];
    this.update('off', []);
  }

  /** Finds controllers: at the start, plugged in later, and back after they switched profile or mode. */
  look() {
    const all = this.io.find(inPcMode);
    const found = all.filter(isTarantula);
    let denied = false;
    for (const f of found) {
      if (!f.pcMode || this.pads.some((p) => p.name === f.name)) continue;
      try {
        this.pads.push({ name: f.name, fd: this.io.open(f.name), last: [], spoke: false, writing: false, closed: false });
      } catch (e: any) {
        if (e?.code === 'EACCES' || e?.code === 'EPERM') denied = true;
      }
    }
    const state = this.pads.length ? 'open' : denied ? 'denied' : found.length ? 'other-mode' : 'none';
    // For the log: also a GameSir controller that isn't one of these.
    const products = [...new Set(all.map((f) => f.product.toString(16)))].join(' ');
    const channels = this.io.describe?.().join(', ') || undefined;
    if ((products || channels) && this.logged !== `${state} ${products} ${channels}`) {
      this.logged = `${state} ${products} ${channels}`;
      this.log('controller extra buttons', { state, products, channels });
    }
    this.update(state, this.held);
  }

  /** Reads what came in since the last time. A button pressed and let go in between still counts as held once. */
  tick() {
    const held = new Set<number>();
    for (const pad of [...this.pads]) {
      const seen = new Set<number>();
      let reports = 0;
      try {
        for (let i = 0; i < 128; i++) {
          const size = this.io.read(pad.fd, this.buffer);
          if (!size) break;
          const now = extraButtons(this.buffer.subarray(0, size));
          if (!now) continue;
          reports++;
          pad.last = now;
          now.forEach((b) => seen.add(b));
        }
      } catch {
        this.pads = this.pads.filter((p) => p !== pad);
        this.drop(pad);
        continue;
      }
      if (reports && !pad.spoke) {
        pad.spoke = true;
        this.log('controller extra buttons', { state: 'reporting' });
      }
      (reports ? seen : pad.last).forEach((b) => held.add(b));
    }
    this.update(this.state, [...held].sort((a, b) => a - b));
  }

  private keepAlive() {
    for (const pad of this.pads) {
      if (pad.writing) continue;
      pad.writing = true;
      this.io.write(pad.fd, KEEP_ALIVE, () => {
        pad.writing = false;
        if (pad.closed) this.close(pad);
      });
    }
  }

  /** Closes it, after a write that's still on its way (its file number could belong to another file by then). */
  private drop(pad: OpenPad) {
    pad.closed = true;
    if (!pad.writing) this.close(pad);
  }

  private close(pad: OpenPad) {
    try {
      this.io.close(pad.fd);
    } catch {
      // already gone
    }
  }

  private update(state: PadExtraState, held: number[]) {
    if (state === this.state && held.length === this.held.length && held.every((b, i) => b === this.held[i])) return;
    this.state = state;
    this.held = held;
    this.onChange(this.info());
  }
}

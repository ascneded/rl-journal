// Controller shortcuts. A shortcut is a set of buttons held together, by their index in the browser's
// standard gamepad layout (0 = A / Cross, 1 = B / Circle, ... 12-15 = D-pad, 16 = Xbox / PS). The app
// window reads the controllers (also in the background) and tells the main process what was pressed.

export type PadAction = 'pause' | 'finish' | 'skip' | 'routines';
export type PadStyle = 'playstation' | 'xbox' | 'other';
export const PAD_ACTIONS: PadAction[] = ['pause', 'finish', 'skip', 'routines'];

const PLAYSTATION = ['Cross', 'Circle', 'Square', 'Triangle', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', 'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right', 'PS', 'Touchpad'];
const XBOX = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', 'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right', 'Xbox', 'Share'];

/**
 * Buttons that Windows and Linux don't pass on as gamepad buttons, read from the controller itself (main/padExtra.ts):
 * the GameSir Tarantula 8K's own. Numbered from 40, above any button the browser reports.
 */
export const PAD_EXTRA = { L4: 40, R4: 41, C1: 42, C2: 43, C3: 44, C4: 45, T1: 46, T2: 47, T3: 48, M: 49, Share: 50 } as const;
const EXTRA_NAMES = new Map<number, string>(Object.entries(PAD_EXTRA).map(([name, index]) => [index, name]));
export const isExtraButton = (index: number) => EXTRA_NAMES.has(index);

/**
 * off: not being read · none: no such controller · open: being read · denied: found, but this user may not read it
 * (Windows: another program keeps it to itself) ·
 * other-mode: found, but it only reports these buttons in PC mode
 */
export type PadExtraState = 'off' | 'none' | 'open' | 'denied' | 'other-mode';
/** A stick pushed up (-1), down (1) or neither, like the browser's axes. */
export type Stick = -1 | 0 | 1;
/** How far a stick has to be pushed to count (0-1). */
export const STICK_AT = 0.6;

export interface PadExtraInfo {
  state: PadExtraState;
  held: number[];
}
/** Windows: the Xbox-type controllers (main/xinput.ts), by the browser's button numbers. */
export interface XboxInfo {
  /** How many are connected. */
  count: number;
  held: number[];
  /** The left stick: up (-1), down (1) or neither. */
  stick?: Stick;
}
/** Lets the person at the computer read GameSir controllers (Linux). Works in bash, zsh and fish. */
export const PAD_RULE_COMMAND =
  `echo 'SUBSYSTEM=="hidraw", ATTRS{idVendor}=="3537", TAG+="uaccess"' | sudo tee /etc/udev/rules.d/70-rl-journal-gamesir.rules && sudo udevadm control --reload-rules && sudo udevadm trigger`;

/** Which button names a controller uses, from its name ("DualSense Wireless Controller (... Vendor: 054c ...)"). */
export function padStyle(id: string, mapping?: string): PadStyle {
  if (/054c|dualsense|dualshock|playstation|wireless controller/i.test(id)) return 'playstation';
  if (mapping === 'standard' || /xbox|xinput|x-box|045e/i.test(id)) return 'xbox';
  return 'other';
}

export function buttonLabel(index: number, style: PadStyle) {
  const names = style === 'playstation' ? PLAYSTATION : style === 'xbox' ? XBOX : [];
  return EXTRA_NAMES.get(index) ?? names[index] ?? `Button ${index + 1}`;
}

/** "PS + D-pad up" */
export function padComboLabel(buttons: readonly number[], style: PadStyle) {
  return buttons.map((b) => buttonLabel(b, style)).join(' + ');
}

/** A saved combo, cleaned up: whole button numbers, each once, in order, at most 4. */
export function cleanCombo(v: unknown): number[] {
  if (!Array.isArray(v)) return [];
  const out = [...new Set(v.filter((b): b is number => Number.isInteger(b) && b >= 0 && b < 64))].sort((a, b) => a - b);
  return out.length <= 4 ? out : [];
}

const sameCombo = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const inside = (small: readonly number[], big: readonly number[]) => small.length < big.length && small.every((b) => big.includes(b));

export type PadCombos = Partial<Record<PadAction, readonly number[]>>;

/**
 * Turns the buttons held on each frame into shortcut presses: a shortcut fires once when all its buttons
 * are down (held longer, it doesn't repeat). A shortcut whose buttons are part of a bigger one (PS, and
 * PS + Cross) fires when it's let go instead, unless the bigger one was pressed meanwhile.
 */
export class PadChords {
  private combos: PadCombos = {};
  private key = '';
  private down = new Set<PadAction>();
  /** Small shortcuts waiting for their release (cancelled when a bigger one fires). */
  private waiting = new Set<PadAction>();

  setCombos(combos: PadCombos) {
    const key = JSON.stringify(PAD_ACTIONS.map((a) => combos[a] ?? []));
    if (key === this.key) return;
    this.key = key;
    this.combos = combos;
    this.reset();
  }

  reset() {
    this.down.clear();
    this.waiting.clear();
  }

  frame(pressed: ReadonlySet<number>): PadAction[] {
    const fired: PadAction[] = [];
    const complete = new Set(PAD_ACTIONS.filter((a) => (this.combos[a]?.length ?? 0) > 0 && this.combos[a]!.every((b) => pressed.has(b))));
    for (const a of PAD_ACTIONS) {
      const was = this.down.has(a);
      const is = complete.has(a);
      if (is && !was) {
        if (this.hasBigger(a)) this.waiting.add(a);
        else {
          fired.push(a);
          // A bigger shortcut fired: the smaller ones inside it don't.
          for (const w of [...this.waiting]) if (inside(this.combos[w]!, this.combos[a]!)) this.waiting.delete(w);
        }
      }
      if (!is && was && this.waiting.delete(a)) fired.push(a);
    }
    this.down = complete;
    return fired;
  }

  private hasBigger(a: PadAction) {
    const c = this.combos[a]!;
    return PAD_ACTIONS.some((o) => o !== a && (this.combos[o]?.length ?? 0) > 0 && inside(c, this.combos[o]!));
  }
}

/**
 * One press never does two things: what was held just before a change (a question was answered, the routines opened) counts
 * for nothing until it's let go.
 */
export class FreshPresses {
  private old = new Set<number>();
  private last = new Set<number>();
  private lastAt = 0;
  private from = 0;

  restart(now: number) {
    if (now - this.lastAt < 2000) this.last.forEach((b) => this.old.add(b));
    this.from = now;
  }

  frame(pressed: ReadonlySet<number>, now: number): Set<number> {
    // (Right after a restart a controller may not be read yet: nothing held then doesn't mean let go.)
    if (now - this.from > 150) for (const b of [...this.old]) if (!pressed.has(b)) this.old.delete(b);
    this.last = new Set(pressed);
    this.lastAt = now;
    return new Set([...pressed].filter((b) => !this.old.has(b)));
  }
}

/** How long to hold a shortcut to answer a question. */
export const ANSWER_HOLD_MS = 700;

/**
 * Answers a question on the overlay: the pause shortcut held = yes, the done shortcut held = no. Held and not pressed,
 * because these can be buttons the game uses too (Options opens its menu): a press while playing isn't an answer. A short
 * press still does what it always does (it pauses the timer that's running).
 */
export class PadAnswer {
  private since: { action: 'pause' | 'finish'; at: number } | null = null;
  /** Part of a bigger shortcut that was pressed: not an answer until it's let go. */
  private spoiled = false;

  reset() {
    this.since = null;
    this.spoiled = false;
  }

  /** true / false = the answer, 'pause' / 'finish' = only pressed. */
  frame(pressed: ReadonlySet<number>, combos: PadCombos, now: number): boolean | 'pause' | 'finish' | null {
    const down = (a: PadAction) => !!combos[a]?.length && combos[a]!.every((b) => pressed.has(b));
    const held = (['pause', 'finish'] as const).filter(down);
    if (!held.length) {
      const pressedOnly = this.spoiled ? null : (this.since?.action ?? null);
      this.reset();
      return pressedOnly;
    }
    // Both at once, or one that's inside a bigger shortcut that's down: the bigger one is meant.
    const action = held.find((a) => !held.some((o) => o !== a && inside(combos[a]!, combos[o]!))) ?? held[0];
    if (PAD_ACTIONS.some((o) => o !== action && down(o) && inside(combos[action]!, combos[o]!))) this.spoiled = true;
    if (this.spoiled) return null;
    if (this.since?.action !== action) this.since = { action, at: now };
    if (now - this.since.at < ANSWER_HOLD_MS) return null;
    this.reset();
    this.spoiled = true; // once per hold
    return action === 'pause';
  }
}

export type PadNavKey = 'Up' | 'Down' | 'Enter' | 'Escape';
const NAV_FIRST_MS = 380;
const NAV_NEXT_MS = 110;

/** Moves through a list with the D-pad or the left stick (held: it goes on), Cross / A picks, Circle / B closes. */
export class PadNav {
  private last = new Set<PadNavKey>();
  private again = 0;

  reset() {
    this.last.clear();
  }

  frame(pressed: ReadonlySet<number>, stick: Stick, now: number): PadNavKey[] {
    const down = new Set<PadNavKey>();
    if (pressed.has(12) || stick === -1) down.add('Up');
    else if (pressed.has(13) || stick === 1) down.add('Down');
    if (pressed.has(0)) down.add('Enter');
    if (pressed.has(1)) down.add('Escape');
    const out: PadNavKey[] = [];
    for (const k of down) {
      if (!this.last.has(k)) {
        out.push(k);
        if (k === 'Up' || k === 'Down') this.again = now + NAV_FIRST_MS;
      } else if ((k === 'Up' || k === 'Down') && now >= this.again) {
        out.push(k);
        this.again = now + NAV_NEXT_MS;
      }
    }
    this.last = down;
    return out;
  }
}

/** Where the left sticks of these controllers are pushed. */
export function leftStick(pads: ReadonlyArray<{ axes?: ReadonlyArray<number> } | null>): Stick {
  for (const p of pads) {
    const y = p?.axes?.[1] ?? 0;
    if (Math.abs(y) >= STICK_AT) return y < 0 ? -1 : 1;
  }
  return 0;
}

/** Which other shortcut already uses exactly these buttons. */
export function comboTakenBy(combo: readonly number[], combos: PadCombos, self: PadAction): PadAction | null {
  if (!combo.length) return null;
  return PAD_ACTIONS.find((a) => a !== self && combos[a]?.length && sameCombo(combos[a]!, combo)) ?? null;
}

/**
 * Records a shortcut: everything held together until all buttons are let go. Buttons already held when
 * recording starts are ignored until they're released.
 */
export class PadRecorder {
  private phase: 'release' | 'idle' | 'collect' = 'idle';
  private got = new Set<number>();
  private started = false;

  frame(pressed: ReadonlySet<number>): number[] | null {
    if (!this.started) {
      this.started = true;
      if (pressed.size) this.phase = 'release';
    }
    if (this.phase === 'release') {
      if (!pressed.size) this.phase = 'idle';
      return null;
    }
    if (pressed.size) {
      this.phase = 'collect';
      for (const b of pressed) this.got.add(b);
      return null;
    }
    if (this.phase !== 'collect') return null;
    const combo = [...this.got].sort((a, b) => a - b).slice(0, 4);
    this.got.clear();
    this.phase = 'idle';
    return combo;
  }
}

/** The buttons held right now on any controller (triggers count from halfway down). */
export function heldButtons(pads: ReadonlyArray<{ buttons: ReadonlyArray<{ pressed: boolean; value: number }> } | null>): Set<number> {
  const held = new Set<number>();
  for (const p of pads) {
    if (!p) continue;
    p.buttons.forEach((b, i) => {
      if (i === 6 || i === 7 ? b.value > 0.5 : b.pressed) held.add(i);
    });
  }
  return held;
}

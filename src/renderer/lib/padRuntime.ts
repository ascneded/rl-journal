// Controller shortcuts: while a timer exists (or the overlay asks something) and a shortcut is set, the
// app window reads the controllers 50 times a second and tells the main process what was pressed. The
// window keeps running in the background (backgroundThrottling is off), so this works while you play.
// 1.64: also while Rocket League is open and the routines have a shortcut, and while they're open over the game: then the
// controller moves through the list.
import {
  FreshPresses,
  heldButtons,
  isExtraButton,
  leftStick,
  PadAnswer,
  PadChords,
  PadNav,
  padStyle,
  type PadCombos,
  type PadExtraInfo,
  type PadExtraState,
  type PadStyle,
  type XboxInfo,
} from '../../shared/pad';
import { useStore } from '../store';

let suspended = false;
/** While a controller shortcut is being recorded in Settings, the shortcuts do nothing. */
export function suspendPad(on: boolean) {
  suspended = on;
  syncExtra();
  syncXbox();
}

// Buttons the browser doesn't see (main/padExtra.ts). Read while recording, and while a shortcut that has
// one of them can be used.
let extra: PadExtraInfo = { state: 'off', held: [] };
let shortcutNeedsExtra = false;
let extraOn = false;
function syncExtra() {
  const want = suspended || shortcutNeedsExtra;
  if (want === extraOn) return;
  extraOn = want;
  window.rlj.padExtra(want);
}

// Windows: Xbox-type controllers come from the main process, because this window only gets their buttons while it's in
// front (main/xinput.ts). Read while recording and while a shortcut can be used.
let xbox: XboxInfo = { count: 0, held: [] };
let shortcutsOn = false;
let xboxOn = false;
function syncXbox() {
  const want = suspended || shortcutsOn;
  if (want === xboxOn) return;
  xboxOn = want;
  window.rlj.padXbox(want);
}

/** Everything held on these controllers and the ones the browser doesn't see. */
function allHeld(pads: Gamepad[]) {
  // While this window is in front the browser sees the Xbox-type ones too, a little earlier or later: not both, or one
  // quick press could count twice. (Other controllers have "Vendor: 054c" and the like in their name there.)
  const held = heldButtons(xbox.count ? pads.filter((p) => p.id.includes('Vendor:')) : pads);
  extra.held.forEach((b) => held.add(b));
  xbox.held.forEach((b) => held.add(b));
  return held;
}

export interface PadSnapshot {
  held: Set<number>;
  /** The style of the first controller connected (for button names), null with none. */
  style: PadStyle | null;
  count: number;
  extra: PadExtraState;
}

/** The controllers right now. Browsers show a controller only after one of its buttons was pressed. */
export function readPads(): PadSnapshot {
  const pads = [...(navigator.getGamepads?.() ?? [])].filter((p): p is Gamepad => !!p && p.connected);
  const style = pads[0] ? padStyle(pads[0].id, pads[0].mapping) : xbox.count ? 'xbox' : null;
  return { held: allHeld(pads), style, count: Math.max(pads.length, xbox.count, extra.state === 'open' ? 1 : 0), extra: extra.state };
}

export function currentCombos(): PadCombos {
  const s = useStore.getState().data.settings;
  return { pause: s.padPause, finish: s.padFinish, skip: s.padSkip, routines: s.padRoutines };
}

/** What the buttons do right now: run the shortcuts, answer the overlay's question, or move through the routines. */
type Mode = 'off' | 'shortcuts' | 'question' | 'routines';

export function startPad() {
  const chords = new PadChords();
  const fresh = new FreshPresses();
  const answer = new PadAnswer();
  const nav = new PadNav();
  const seen = new Set<string>();
  let poll: number | null = null;
  let mode: Mode = 'off';
  let gameAround = false;
  let routinesOpen = false;
  const tick = () => {
    const pads = [...(navigator.getGamepads?.() ?? [])].filter((p): p is Gamepad => !!p && p.connected);
    for (const p of pads) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      window.rlj.padSeen({ style: padStyle(p.id, p.mapping), mapping: p.mapping, name: p.id });
    }
    if (suspended) return chords.reset();
    const now = Date.now();
    const held = fresh.frame(allHeld(pads), now);
    if (mode === 'routines') for (const key of nav.frame(held, leftStick(pads) || (xbox.stick ?? 0), now)) window.rlj.routinesKey(key);
    if (mode === 'question') {
      const a = answer.frame(held, currentCombos(), now);
      if (typeof a === 'boolean') window.rlj.padAnswer(a);
      else if (a && useStore.getState().timer) window.rlj.padPress(a);
    }
    for (const action of chords.frame(held)) window.rlj.padPress(action);
  };
  window.rlj.onPadExtra((info) => {
    extra = info;
    if (poll !== null) tick(); // right away: a quick press can be over by the next look
  });
  window.rlj.onPadXbox((info) => {
    xbox = info;
    if (poll !== null) tick();
  });
  const sync = () => {
    const { timer, prompt, overlayClosed } = useStore.getState();
    const all = currentCombos();
    const asking = !!prompt?.accept && !overlayClosed;
    const next: Mode = routinesOpen ? 'routines' : asking ? 'question' : timer || prompt?.accept || (gameAround && all.routines?.length) ? 'shortcuts' : 'off';
    // Only what can be used now: over the routines nothing but closing them, for a question not the two that answer it.
    const combos: PadCombos = next === 'routines' || (next === 'shortcuts' && !timer) ? { routines: all.routines } : next === 'question' ? { skip: all.skip, routines: all.routines } : all;
    if (next !== mode) {
      mode = next;
      // A button that's still down from what came before isn't a new press: one press never does two things.
      fresh.restart(Date.now());
      chords.reset();
      answer.reset();
      nav.reset();
    }
    chords.setCombos(combos);
    const used = next === 'question' ? all : combos;
    const any = Object.values(used).some((c) => c && c.length > 0);
    const want = next === 'routines' || (next !== 'off' && any);
    shortcutNeedsExtra = want && Object.values(used).some((c) => c?.some(isExtraButton));
    syncExtra();
    shortcutsOn = want;
    syncXbox();
    if (want && poll === null) {
      fresh.restart(Date.now());
      poll = window.setInterval(tick, 20);
    }
    if (!want && poll !== null) {
      window.clearInterval(poll);
      poll = null;
      chords.reset();
    }
  };
  window.rlj.onGameAround?.((around) => {
    gameAround = around;
    sync();
  });
  window.rlj.onRoutinesOpen?.((open) => {
    routinesOpen = open;
    sync();
  });
  sync();
  useStore.subscribe(sync);
}

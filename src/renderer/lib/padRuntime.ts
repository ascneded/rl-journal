// Controller shortcuts: while a timer exists (or the overlay asks something) and a shortcut is set, the
// app window reads the controllers 50 times a second and tells the main process what was pressed. The
// window keeps running in the background (backgroundThrottling is off), so this works while you play.
import { heldButtons, isExtraButton, PadChords, padStyle, type PadCombos, type PadExtraInfo, type PadExtraState, type PadStyle, type XboxInfo } from '../../shared/pad';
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
  return { pause: s.padPause, finish: s.padFinish, skip: s.padSkip };
}

export function startPad() {
  const chords = new PadChords();
  const seen = new Set<string>();
  let poll: number | null = null;
  const tick = () => {
    const pads = [...(navigator.getGamepads?.() ?? [])].filter((p): p is Gamepad => !!p && p.connected);
    for (const p of pads) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      window.rlj.padSeen({ style: padStyle(p.id, p.mapping), mapping: p.mapping, name: p.id });
    }
    if (suspended) return chords.reset();
    for (const action of chords.frame(allHeld(pads))) window.rlj.padPress(action);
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
    const { timer, prompt } = useStore.getState();
    const combos = currentCombos();
    chords.setCombos(combos);
    const any = Object.values(combos).some((c) => c && c.length > 0);
    const want = any && (!!timer || !!prompt?.accept);
    shortcutNeedsExtra = want && Object.values(combos).some((c) => c?.some(isExtraButton));
    syncExtra();
    shortcutsOn = want;
    syncXbox();
    if (want && poll === null) poll = window.setInterval(tick, 20);
    if (!want && poll !== null) {
      window.clearInterval(poll);
      poll = null;
      chords.reset();
    }
  };
  sync();
  useStore.subscribe(sync);
}

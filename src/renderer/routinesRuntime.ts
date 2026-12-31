// 1.64: fills in the routines over the game (main/gamePicker.ts, routinePicker.ts) while they're open, and starts what's
// picked there. The timer starts first and then the window closes, so the game is back in front with the timer running.
import { useStore } from './store';
import { replaceTimerQuestion } from './components/TimerPill';
import { readPads } from './lib/padRuntime';
import { resumeRoutine, routineRows, startRoutineToday, stopsTimer, todayOf } from './lib/routineGo';
import { buttonLabel } from '../shared/pad';
import type { RoutinePickerState } from '../shared/routinePicker';

let open = false;
let busy = false;
/** The row that was picked while another timer runs: picking it once more is yes. */
let asked = '';
let askedAt = 0;
/** A key held down repeats (on Linux it can't be told apart): that's not the second press. */
const REPEAT_MS = 700;
let sent = '';
let clock: number | null = null;

export function routinePickerState(): RoutinePickerState {
  const { data, timer } = useStore.getState();
  const rows = routineRows(data, timer);
  const style = readPads().style ?? (data.settings.padRoutines.length ? data.settings.padStyle ?? null : null);
  return {
    rows,
    ...(todayOf(data) ? {} : { blocked: 'No season covers today. Add one on the Seasons page of RL Journal NewPath first.' }),
    ...(asked && timer && stopsTimer(asked, timer) ? { question: { id: asked, ...replaceTimerQuestion(timer) } } : {}),
    ...(style ? { pad: { go: buttonLabel(0, style), close: buttonLabel(1, style) } } : {}),
  };
}

function push() {
  if (!open) return;
  const state = routinePickerState();
  const text = JSON.stringify(state);
  if (text === sent) return;
  sent = text;
  window.rlj.routinesState(state);
}

/** A row was picked. */
export async function pickRoutine(id: string) {
  if (busy) return;
  const state = routinePickerState();
  if (state.blocked || !state.rows.some((r) => r.id === id)) return;
  if (stopsTimer(id, useStore.getState().timer)) {
    const now = Date.now();
    const again = asked === id && now - askedAt > REPEAT_MS;
    askedAt = now;
    if (!again) {
      asked = id;
      push();
      return;
    }
  }
  asked = '';
  busy = true;
  try {
    const today = todayOf(useStore.getState().data)!;
    const [kind, what] = [id.slice(0, 4), id.slice(4)];
    if (kind === 'day:') await resumeRoutine({ seasonId: today.season.id, dayId: today.day.id, dayRoutineId: what }, false);
    else await startRoutineToday(what, true, false);
  } finally {
    busy = false;
    await window.rlj.routinesHide();
  }
}

export function startRoutinePicker() {
  window.rlj.onRoutinesOpen((now) => {
    open = now;
    asked = '';
    sent = '';
    if (clock !== null) window.clearInterval(clock);
    // The clock of a paused or running timer is in the list, and a controller can wake up while it's open.
    clock = open ? window.setInterval(push, 1000) : null;
    push();
  });
  window.rlj.onRoutinesGo((id) => void pickRoutine(id));
  useStore.subscribe(push);
}

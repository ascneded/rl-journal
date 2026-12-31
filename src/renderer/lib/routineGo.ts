// 1.64: start a routine for today, or go on with one that's halfway: used by the Routines page, the day page and the
// routines over the game (F4).
import { activityById, currentDate, dayForDate, findDayRoutine, findSeason, fmtItemPlan, fmtItemValue, itemKind, nextRoutineItem, routineItemStates, routineLengthLabel, routineProgress, sectionById, startRoutineOnDay } from './journal';
import { fmtMinutes, plural } from './format';
import { afterRoutineAdded, clockLabel, startRoutineItemTimer, type RoutineItemRef } from './routineTimer';
import { useStore } from '../store';
import { fmtClock, isCount, isCountUp, isEnded, isReady, isRunning, logsBeforeNext, remainingMs, elapsedMs, type TimerState } from '../../shared/timer';
import type { RoutineRow } from '../../shared/routinePicker';
import type { AppData, Day, DayRoutine } from '../../shared/model';

export type DayRoutineRef = Omit<RoutineItemRef, 'itemId'>;

export const todayOf = (data: AppData) => dayForDate(data, currentDate(data.settings));

/** This saved routine on a day, begun or added but not finished yet (the newest one if there are more). */
export function unfinishedRoutine(day: Day | undefined, routineId: string): DayRoutine | undefined {
  return day?.routines?.filter((r) => r.routineId === routineId && nextRoutineItem(day, r)).pop();
}

const timerOf = (t: TimerState | null, dr: DayRoutine) => (t?.routine?.dayRoutineId === dr.id ? t : null);

/** What comes after a finished countdown that waits for done: the next item that isn't the one it's for. */
function afterEnded(day: Day, dr: DayRoutine, t: TimerState) {
  return nextRoutineItem(day, { ...dr, items: dr.items.filter((i) => i.id !== t.routine?.itemId) });
}

/** Its timer runs now (or its amount waits on the overlay): nothing to resume. */
export function routineRunning(dr: DayRoutine, timer: TimerState | null) {
  const own = timerOf(timer, dr);
  return !!own && !isEnded(own) && (isRunning(own) || isCount(own));
}

/** What going on with it does, in words: "Air dribble · 7:43 left". */
export function resumeLabel(data: AppData, day: Day, dr: DayRoutine, timer: TimerState | null, now = Date.now()): string {
  const own = timerOf(timer, dr);
  if (own && !isEnded(own)) {
    if (isCount(own) || isReady(own) || isRunning(own)) return own.activityName;
    return `${own.activityName} · ${isCountUp(own) ? `at ${fmtClock(elapsedMs(own, now))}` : `${fmtClock(remainingMs(own, now))} left`}`;
  }
  const next = own ? afterEnded(day, dr, own) : nextRoutineItem(day, dr);
  if (!next) return '';
  const name = activityById(data, next.activityId)?.name ?? 'next item';
  if (itemKind(next) === 'amount') return `${fmtItemValue(next, routineItemStates(day).get(next.id)?.remaining ?? 0)} ${name}`;
  const clock = clockLabel(day, next);
  return clock ? `${name} · ${clock}` : name;
}

/**
 * Go on with a routine: its paused (or not started yet) timer runs, else the timer of the next item starts, where that one
 * was. Nothing to do when its timer runs already. `ask`: confirm first when another timer would be stopped.
 */
export async function resumeRoutine(ref: DayRoutineRef, ask = true): Promise<boolean> {
  const { data, timer } = useStore.getState();
  const day = findSeason(data, ref.seasonId)?.days.find((d) => d.id === ref.dayId);
  const dr = day ? findDayRoutine(day, ref.dayRoutineId) : undefined;
  if (!day || !dr) return false;
  const own = timerOf(timer, dr);
  if (own && !isEnded(own)) {
    if (!isCount(own) && !isRunning(own)) await window.rlj.timerControl('toggle');
    return true;
  }
  // Its time is up and it waits for done: starting the next one logs it; the last one is logged by itself.
  const next = own ? afterEnded(day, dr, own) : nextRoutineItem(day, dr);
  if (next) return startRoutineItemTimer({ ...ref, itemId: next.id }, ask);
  if (own) await window.rlj.timerControl('finish');
  return !!own;
}

/** Put a saved routine on today and start its first timer (`runNow`), or only add it. Returns where it is. */
export async function startRoutineToday(routineId: string, runNow: boolean, ask = true): Promise<DayRoutineRef | null> {
  const { data, mutate } = useStore.getState();
  const today = todayOf(data);
  const routine = data.routines.find((r) => r.id === routineId);
  if (!today || !routine?.items.length) return null;
  let dayRoutineId = '';
  mutate((d) => {
    const day = findSeason(d, today.season.id)?.days.find((x) => x.id === today.day.id);
    if (day) dayRoutineId = startRoutineOnDay(day, routine).id;
  });
  if (!dayRoutineId) return null;
  const ref = { seasonId: today.season.id, dayId: today.day.id, dayRoutineId };
  await afterRoutineAdded(ref, runNow, ask);
  return ref;
}

/** Would starting or resuming this stop a timer without logging it? */
export function stopsTimer(rowId: string, timer: TimerState | null): boolean {
  if (!timer || logsBeforeNext(timer)) return false;
  return rowId !== `day:${timer.routine?.dayRoutineId}`;
}

/** The list for the routines over the game: today's unfinished ones first (Resume), then the saved ones (Start). */
export function routineRows(data: AppData, timer: TimerState | null, now = Date.now()): RoutineRow[] {
  const day = todayOf(data)?.day;
  const color = (activityId: string) => {
    const a = activityById(data, activityId);
    return a && sectionById(data, a.sectionId)?.color;
  };
  const name = (activityId: string) => activityById(data, activityId)?.name ?? 'Deleted activity';
  const open = day ? (day.routines ?? []).filter((r) => nextRoutineItem(day, r)) : [];
  // The one with the timer first, then the newest.
  const mine = [...open].reverse().sort((a, b) => Number(!!timerOf(timer, b)) - Number(!!timerOf(timer, a)));
  const rows = mine.map((dr): RoutineRow => {
    const states = routineItemStates(day!);
    const p = routineProgress(day!, dr);
    const own = timerOf(timer, dr);
    const current = own && !isEnded(own) ? own.routine!.itemId : (own ? afterEnded(day!, dr, own) : nextRoutineItem(day!, dr))?.id;
    const running = routineRunning(dr, timer);
    const label = resumeLabel(data, day!, dr, timer, now);
    return {
      id: `day:${dr.id}`,
      name: dr.name,
      sub: [`${p.done} of ${p.total} done`, p.minutesTotal > 0 && `${fmtMinutes(p.minutesDone)} of ${fmtMinutes(p.minutesTotal)}`].filter(Boolean).join(' · '),
      resume: true,
      progress: p.total ? p.done / p.total : 0,
      action: running ? 'Running: back to the game' : label ? `Resume: ${label}` : 'Finish it',
      items: dr.items.map((i) => {
        const st = states.get(i.id);
        const done = !!st?.done;
        const part = !done && st?.progress && itemKind(i) !== 'stopwatch' ? `${fmtItemValue(i, st.progress)} / ` : '';
        return { name: name(i.activityId), value: part + fmtItemPlan(i), done, next: i.id === current, color: color(i.activityId) };
      }),
    };
  });
  for (const r of data.routines) {
    if (!r.items.length || unfinishedRoutine(day, r.id)) continue;
    const done = !!day?.routines?.some((x) => x.routineId === r.id);
    const length = routineLengthLabel(r.items);
    rows.push({
      id: `new:${r.id}`,
      name: r.name,
      sub: [plural(r.items.length, 'item'), length].filter(Boolean).join(' · '),
      resume: false,
      ...(done ? { done } : {}),
      action: done ? `Start ${r.name} again` : `Start ${r.name}`,
      items: r.items.map((i) => ({ name: name(i.activityId), value: fmtItemPlan(i), done: false, next: false, color: color(i.activityId) })),
    });
  }
  return rows;
}

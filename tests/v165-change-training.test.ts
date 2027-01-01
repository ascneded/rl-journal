// 1.65 (owner's wishes): change a routine training's timer on the day, and do the full time anyway.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  const f = { started: [] as any[] };
  (globalThis as any).window = {
    addEventListener: () => undefined,
    setInterval: () => 1,
    clearInterval: () => undefined,
    rlj: { platform: 'win32', timerStart: async (t: any) => void f.started.push(t), timerControl: async () => undefined, saveData: async () => undefined, overlayPrompt: () => undefined },
  };
  return f;
});

import { useStore } from '../src/renderer/store';
import { DayRoutines } from '../src/renderer/components/DayRoutines';
import { changeRoutineItemNow } from '../src/renderer/lib/routineTimer';
import { addToDay, changeRoutineItem, completeRoutineItem, createDefaultData, createRoutine, createSeason, dayTotal, findOrCreateActivity, itemKind, keepRoutineClock, normalizeData, routineClock, routineItemState, startRoutineOnDay, undoRoutineItem } from '../src/renderer/lib/journal';

/** air dribble 15, dribbling 15, air dribble 15 again, 50 kickoffs. */
function setup() {
  const data = createDefaultData();
  const [air, drib, kick] = ['air dribble', 'dribbling', 'kickoffs'].map((n) => findOrCreateActivity(data, 'sec-training', n, 'time').id);
  const routine = createRoutine(data, 'current daily', [
    { activityId: air, minutes: 15 },
    { activityId: drib, minutes: 15 },
    { activityId: air, minutes: 15 },
    { activityId: kick, kind: 'amount', minutes: 0, amount: 50 },
  ]);
  const season = createSeason(data, 25, '2026-12-09', 30);
  const day = season.days[0];
  const dr = startRoutineOnDay(day, routine);
  const outside = (minutes: number, id = air) => addToDay(day, { activityId: id, measure: 'time', minutes }, true, { by: 'timer' });
  const st = (i: number) => routineItemState(day, dr.items[i].id);
  const change = (i: number, c: any, ran?: any) => changeRoutineItem(day, dr.id, dr.items[i].id, c, ran);
  return { data, season, day, dr, air, drib, outside, st, change };
}

describe('do the full time anyway', () => {
  it('asks for the whole time again; the day keeps what was logged, and no other training gets it', () => {
    const { day, dr, air, outside, st, change } = setup();
    outside(2);
    expect(st(0)).toMatchObject({ progress: 2, remaining: 13, outside: 2 });
    expect(change(0, { full: true })).toBe(true);
    expect(st(0)).toMatchObject({ progress: 0, remaining: 15, outside: 0, done: false });
    expect(st(2)).toMatchObject({ progress: 0, remaining: 15 });
    completeRoutineItem(day, dr.id, dr.items[0].id, 15, undefined, 'timer');
    expect(st(0)).toMatchObject({ progress: 15, done: true });
    expect(st(2).progress).toBe(0);
    expect(dayTotal(day, air, 'time')).toBe(17);
    undoRoutineItem(day, dr.id, dr.items[0].id);
    expect(st(0)).toMatchObject({ remaining: 15, done: false });
  });

  it('works for a training that was ticked off by it, and can be taken back', () => {
    const { outside, st, change } = setup();
    outside(20);
    expect(st(0).done).toBe(true);
    expect(st(2).progress).toBe(5);
    change(0, { full: true });
    expect(st(0)).toMatchObject({ done: false, remaining: 15 });
    expect(st(2).progress).toBe(5);
    outside(4); // trained outside again later: that one still counts for the other
    expect(st(0).progress).toBe(0);
    expect(st(2).progress).toBe(9);
    change(0, { full: false });
    expect(st(0).done).toBe(true);
  });

  it('isn’t there without training outside the routine, or once the routine did it', () => {
    const { day, dr, outside, change } = setup();
    expect(change(0, { full: true })).toBe(false);
    outside(2);
    completeRoutineItem(day, dr.id, dr.items[0].id);
    expect(change(0, { full: true })).toBe(false);
  });

  it('survives a restart of the app', () => {
    const { data, outside, change } = setup();
    outside(2);
    change(0, { full: true });
    const d = normalizeData(JSON.parse(JSON.stringify(data))).seasons[0].days[0];
    expect(routineItemState(d, d.routines![0].items[0].id).remaining).toBe(15);
  });
});

describe('another kind of timer', () => {
  it('a timer becomes a stopwatch, not done by what was logged outside, and back', () => {
    const { day, dr, outside, st, change } = setup();
    outside(2);
    expect(change(0, { kind: 'stopwatch' })).toBe(true);
    expect(itemKind(dr.items[0])).toBe('stopwatch');
    expect(st(0)).toMatchObject({ done: false, progress: 0 });
    expect(st(2).progress).toBe(0);
    expect(change(0, { kind: 'time', value: 20 })).toBe(true);
    expect(st(0)).toMatchObject({ progress: 2, remaining: 18 });
    change(0, { kind: 'stopwatch' });
    completeRoutineItem(day, dr.id, dr.items[0].id, 7, undefined, 'stopwatch');
    expect(st(0)).toMatchObject({ done: true, progress: 7 });
  });

  it('an amount becomes a stopwatch, also with time on that activity already', () => {
    const { dr, outside, st, change } = setup();
    outside(6, dr.items[3].activityId);
    expect(change(3, { kind: 'stopwatch' })).toBe(true);
    expect(st(3)).toMatchObject({ done: false, progress: 0 });
  });

  it('refuses a time you already have, an empty one, and a finished training', () => {
    const { day, dr, outside, change } = setup();
    outside(5);
    const before = JSON.stringify(dr.items[0]);
    for (const value of [5, 3, 0, undefined]) expect(change(0, { kind: 'time', value })).toBe(false);
    expect(JSON.stringify(dr.items[0])).toBe(before);
    completeRoutineItem(day, dr.id, dr.items[1].id);
    expect(change(1, { kind: 'stopwatch' })).toBe(false);
  });

  it('a training left halfway goes on from the same point', () => {
    const { day, dr, st, change } = setup();
    const id = dr.items[0].id;
    completeRoutineItem(day, dr.id, id, 5, undefined, 'timer');
    keepRoutineClock(day, dr.id, id, { elapsedMs: 300_000, durationMs: 900_000, logged: 5 });
    change(0, { kind: 'time', value: 20 });
    expect(routineClock(day, dr.items[0])).toEqual({ durationMs: 1_200_000, elapsedMs: 300_000, loggedMinutes: 5 });
    change(0, { kind: 'stopwatch' });
    expect(routineClock(day, dr.items[0])).toEqual({ durationMs: 0, elapsedMs: 300_000, loggedMinutes: 5 });
    expect(st(0).done).toBe(false);
    expect(change(0, { kind: 'amount', value: 10 })).toBe(false); // its time would be lost
  });

  it('the saved routine stays as it is', () => {
    const { data, change } = setup();
    change(0, { kind: 'stopwatch' });
    expect(itemKind(data.routines[0].items[0])).toBe('time');
  });
});

describe('with its timer on', () => {
  beforeEach(() => void (fake.started.length = 0));
  function live(more: object, minutes = 2) {
    const s = setup();
    if (minutes) s.outside(minutes);
    const ref = { seasonId: s.season.id, dayId: s.day.id, dayRoutineId: s.dr.id, itemId: s.dr.items[0].id };
    useStore.setState({ data: s.data, timer: { id: 't', activityId: s.air, mode: 'down', durationMs: 780_000, startedAt: null, accumulatedMs: 0, seasonId: ref.seasonId, dayId: ref.dayId, routine: { dayRoutineId: ref.dayRoutineId, itemId: ref.itemId }, ...more } as any });
    return ref;
  }

  it('one that waits is set up again with the full time, still waiting', async () => {
    expect(await changeRoutineItemNow(live({ ready: true }), { full: true })).toBe(true);
    expect(fake.started).toMatchObject([{ mode: 'down', durationMs: 900_000, paused: true }]);
    expect(fake.started[0].resume).toBeUndefined();
  });

  it('4 minutes in: 11 of the full 15 are left, and a stopwatch goes on at 4:00', async () => {
    await changeRoutineItemNow(live({ accumulatedMs: 240_000, pausedBy: 'away' }), { full: true });
    expect(fake.started[0]).toMatchObject({ durationMs: 900_000, resume: { elapsedMs: 240_000, loggedMinutes: 0 } });
    expect(fake.started[0].paused).toBeUndefined(); // only paused because you're in the app
    await changeRoutineItemNow(live({ accumulatedMs: 240_000 }), { kind: 'stopwatch' });
    expect(fake.started[1]).toMatchObject({ mode: 'up', resume: { elapsedMs: 240_000 }, paused: true });
  });

  it('a time that is over already changes nothing', async () => {
    expect(await changeRoutineItemNow(live({ accumulatedMs: 240_000 }, 0), { kind: 'time', value: 4 })).toBe(false);
    expect(await changeRoutineItemNow(live({ endedAt: 1 }), { kind: 'stopwatch' })).toBe(false);
    expect(fake.started).toEqual([]);
  });
});

describe('the day page', () => {
  it('has both, only where they can be used', () => {
    const { data, season, day, outside, change } = setup();
    outside(2);
    const html = () => {
      const s = { data, timer: null } as any;
      useStore.setState(s);
      Object.assign(useStore.getInitialState(), s);
      return renderToStaticMarkup(createElement(DayRoutines, { season, day }));
    };
    expect(html()).toContain('2m logged outside the routine');
    expect(html().split('Do the full 15m')).toHaveLength(2);
    expect(html().split('ri-change')).toHaveLength(5);
    change(0, { full: true });
    expect(html()).toContain('Doing the full 15m');
    expect(html()).toContain('Count the 2m again');
  });
});

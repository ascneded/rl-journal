// 1.64: Resume for a routine that isn't finished yet, and the routines over the game (F4).
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  const f = { started: [] as any[], control: [] as string[], states: [] as any[], hidden: 0, open: (_: boolean) => undefined as void, go: (_: string) => undefined as void };
  (globalThis as any).window = {
    addEventListener: () => undefined,
    setInterval: () => 1,
    clearInterval: () => undefined,
    rlj: {
      platform: 'win32',
      timerStart: async (t: any) => void f.started.push(t),
      timerControl: async (a: string) => void f.control.push(a),
      routinesState: (s: any) => f.states.push(s),
      routinesHide: async () => void f.hidden++,
      onRoutinesOpen: (cb: any) => (f.open = cb),
      onRoutinesGo: (cb: any) => (f.go = cb),
      mapsCancel: async () => undefined,
      overlayPrompt: () => undefined,
    },
  };
  return f;
});

import { useStore } from '../src/renderer/store';
import { addDays } from '../src/renderer/lib/dates';
import { completeRoutineItem, createDefaultData, createRoutine, createSeason, currentDate, findOrCreateActivity, keepRoutineClock, normalizeData, startRoutineOnDay } from '../src/renderer/lib/journal';
import { resumeRoutine, routineRows, startRoutineToday, stopsTimer, todayOf, unfinishedRoutine } from '../src/renderer/lib/routineGo';
import { pickRoutine, routinePickerState, startRoutinePicker } from '../src/renderer/routinesRuntime';
import { RoutinesPage } from '../src/renderer/pages/RoutinesPage';
import type { AppData } from '../src/shared/model';

function setup(): AppData {
  const data = createDefaultData();
  const date = currentDate(data.settings);
  createSeason(data, 1, addDays(date, -3), 10);
  const [a, b] = ['Air dribble', 'Kickoffs'].map((n) => findOrCreateActivity(data, 'sec-training', n, 'time'));
  createRoutine(data, 'Warm-up', [
    { activityId: a.id, kind: 'time', minutes: 10 },
    { activityId: b.id, kind: 'amount', minutes: 0, amount: 50 },
  ] as any);
  createRoutine(data, 'Mechanics', [{ activityId: a.id, kind: 'time', minutes: 20 }] as any);
  return data;
}

describe('routines', () => {
  let data: AppData;
  const day = () => todayOf(useStore.getState().data)!.day;
  const ref = () => {
    const t = todayOf(useStore.getState().data)!;
    return { seasonId: t.season.id, dayId: t.day.id };
  };
  const timer = (dayRoutineId: string, itemId: string, more: object) =>
    useStore.setState({ timer: { id: 't', activityId: 'x', activityName: 'Air dribble', durationMs: 600_000, startedAt: null, accumulatedMs: 120_000, ...ref(), routine: { dayRoutineId, itemId }, ...more } as any });
  beforeEach(() => {
    fake.started.length = fake.control.length = fake.states.length = fake.hidden = 0;
    data = setup();
    useStore.setState({ data, timer: null, prompt: null });
  });

  it('a routine from the list goes on today and its first timer starts', async () => {
    const r = await startRoutineToday(data.routines[0].id, true, false);
    expect(r).toMatchObject(ref());
    expect(day().routines).toHaveLength(1);
    expect(fake.started).toMatchObject([{ activityName: 'Air dribble', durationMs: 600_000, mode: 'down' }]);
    expect(await startRoutineToday('nope', true, false)).toBeNull();
  });

  it('resumes where it was: the paused timer, the clock of an item left halfway, or the next item', async () => {
    const dr = startRoutineOnDay(day(), data.routines[0]);
    const go = { ...ref(), dayRoutineId: dr.id };
    timer(dr.id, dr.items[0].id, {});
    expect(await resumeRoutine(go, false)).toBe(true);
    expect([fake.control, fake.started]).toEqual([['toggle'], []]);
    // Running: nothing to do.
    timer(dr.id, dr.items[0].id, { startedAt: Date.now() });
    await resumeRoutine(go, false);
    expect([fake.control, fake.started]).toEqual([['toggle'], []]);
    // Its time is up and it waits: the next one starts (which logs it).
    timer(dr.id, dr.items[0].id, { accumulatedMs: 600_000, endedAt: Date.now() });
    await resumeRoutine(go, false);
    expect(fake.started).toMatchObject([{ activityName: 'Kickoffs', mode: 'count', amount: 50 }]);
    // No timer: the first item, from where its clock was.
    useStore.setState({ timer: null });
    keepRoutineClock(day(), dr.id, dr.items[0].id, { elapsedMs: 137_000, durationMs: 600_000, logged: 0 });
    await resumeRoutine(go, false);
    expect(fake.started[1]).toMatchObject({ activityName: 'Air dribble', durationMs: 600_000, resume: { elapsedMs: 137_000 } });
    // The last one waits at 0:00: resuming logs it.
    completeRoutineItem(day(), dr.id, dr.items[1].id);
    timer(dr.id, dr.items[0].id, { accumulatedMs: 600_000, endedAt: Date.now() });
    await resumeRoutine(go, false);
    expect(fake.control).toEqual(['toggle', 'finish']);
  });

  it('the list has today’s unfinished ones first, then the saved ones', () => {
    const dr = startRoutineOnDay(day(), data.routines[0]);
    completeRoutineItem(day(), dr.id, dr.items[1].id);
    let rows = routineRows(data, null);
    expect(rows.map((r) => [r.id, r.resume, r.sub, r.action])).toEqual([
      [`day:${dr.id}`, true, '1 of 2 done · 0m of 10m', 'Resume: Air dribble'],
      [`new:${data.routines[1].id}`, false, '1 item · 20m', 'Start Mechanics'],
    ]);
    expect(rows[0].items.map((i) => [i.name, i.done, i.next])).toEqual([
      ['Air dribble', false, true],
      ['Kickoffs', true, false],
    ]);
    timer(dr.id, dr.items[0].id, {});
    expect(routineRows(data, useStore.getState().timer)[0].action).toBe('Resume: Air dribble · 8:00 left');
    timer(dr.id, dr.items[0].id, { startedAt: Date.now() });
    expect(routineRows(data, useStore.getState().timer)[0].action).toBe('Running: back to the game');
    // Finished: it can be started again.
    completeRoutineItem(day(), dr.id, dr.items[0].id);
    rows = routineRows(data, null);
    expect(rows.map((r) => [r.name, r.resume, r.done, r.action])).toEqual([
      ['Warm-up', false, true, 'Start Warm-up again'],
      ['Mechanics', false, undefined, 'Start Mechanics'],
    ]);
    expect(unfinishedRoutine(day(), data.routines[0].id)).toBeUndefined();
  });

  it('a routine that was deleted since can still be resumed', () => {
    const dr = startRoutineOnDay(day(), data.routines[1]);
    data.routines.pop();
    expect(routineRows(data, null).map((r) => r.id)).toEqual([`day:${dr.id}`, `new:${data.routines[0].id}`]);
  });

  it('over the game: another timer is only stopped after a second press, then the game is back', async () => {
    startRoutinePicker();
    fake.open(true);
    expect(fake.states.at(-1).rows).toHaveLength(2);
    const id = `new:${data.routines[1].id}`;
    useStore.setState({ timer: { id: 'o', activityName: 'Ground shots', mode: 'down', startedAt: 1, accumulatedMs: 0, durationMs: 9e9 } as any });
    expect(stopsTimer(id, useStore.getState().timer)).toBe(true);
    await pickRoutine(id);
    expect(fake.started).toEqual([]);
    expect(fake.states.at(-1).question).toMatchObject({ id, title: 'Replace the running timer?' });
    // Another one was picked instead: asked again.
    await pickRoutine(`new:${data.routines[0].id}`);
    expect(fake.started).toEqual([]);
    // (Enter held down repeats: not a second press.)
    await pickRoutine(`new:${data.routines[0].id}`);
    expect(fake.started).toEqual([]);
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 1500);
    await pickRoutine(`new:${data.routines[0].id}`);
    clock.mockRestore();
    expect(fake.started).toMatchObject([{ activityName: 'Air dribble' }]);
    expect(fake.hidden).toBe(1);
    fake.open(false);
  });

  it('over the game: says so when no season covers today', async () => {
    data.seasons = [];
    useStore.setState({ data: { ...data } });
    expect(routinePickerState().blocked).toContain('No season covers today');
    await pickRoutine(`new:${data.routines[0].id}`);
    expect([fake.started, fake.hidden]).toEqual([[], 0]);
  });

  it('the Routines page shows Resume instead of the two start buttons', () => {
    // (zustand's server snapshot is the state the store was made with.)
    Object.assign(useStore.getInitialState(), { data, timer: null });
    const page = () => renderToStaticMarkup(createElement(RoutinesPage));
    expect(page().match(/Start today/g)).toHaveLength(2);
    startRoutineOnDay(day(), data.routines[0]);
    const html = page();
    expect(html.match(/Start today/g)).toHaveLength(1);
    expect(html).toContain('Resume');
    expect(html).toContain('0 of 2 done');
  });

  it('the shortcut is F4, unless it was taken already', () => {
    const old = createDefaultData();
    delete (old.settings as any).routineHotkey;
    delete (old.settings as any).padRoutines;
    expect(normalizeData(structuredClone(old)).settings).toMatchObject({ routineHotkey: 'F4', padRoutines: [] });
    old.settings.mapHotkey = 'F4';
    expect(normalizeData(structuredClone(old)).settings.routineHotkey).toBe('');
    expect(normalizeData({ ...old, settings: { ...old.settings, routineHotkey: 'F7', padRoutines: [17, 4, 4] } } as any).settings).toMatchObject({ routineHotkey: 'F7', padRoutines: [4, 17] });
  });
});

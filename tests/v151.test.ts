// 1.51: days that end by themselves at a set time, a skipped training's timer goes on from where it was, trainings move
// between sections, and the list of updates.
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppData, LiveMatchResult } from '../src/shared/model';
import type { TimerCompletion, TimerStart, TimerState } from '../src/shared/timer';

const userData = mkdtempSync(join(tmpdir(), 'rlj-151-'));
vi.mock('electron', () => ({ app: { getPath: () => userData } }));
vi.mock('../src/main/log', () => ({ log: () => undefined }));
const store = vi.hoisted(() => {
  const s: { state: any; subs: (() => void)[] } = { state: null, subs: [] };
  const useStore: any = () => undefined;
  useStore.getState = () => s.state;
  useStore.setState = (p: any) => {
    s.state = { ...s.state, ...p };
    s.subs.forEach((f) => f());
  };
  useStore.subscribe = (f: () => void) => s.subs.push(f);
  return { s, useStore };
});
vi.mock('../src/renderer/store', () => ({ useStore: store.useStore, flushSave: () => undefined }));

import { TimerService } from '../src/main/timer';
import { EMPTY_MAPS } from '../src/shared/maps';
import { earlyMinutes, fullMinutes, isWaitingForGame, remainingMs } from '../src/shared/timer';
import {
  activityById,
  activityTargets,
  addToDay,
  autoEndDay,
  canEndDay,
  completeRoutineItem,
  createDefaultData,
  createRoutine,
  createSeason,
  createSection,
  currentDate,
  dateAt,
  dayEndMode,
  dayEndsAt,
  dueDay,
  endDay,
  findOrCreateActivity,
  itemKind,
  keepRoutineClock,
  moveActivityTo,
  moveSectionTo,
  nextRoutineItem,
  normalizeData,
  reopenDay,
  routineClock,
  routineItemState,
  sectionActivities,
  sectionById,
  sectionTargets,
  setDayEnd,
  skipRoutineItem,
  startRoutineOnDay,
  undoRoutineItem,
} from '../src/renderer/lib/journal';
import { applyLiveMatch } from '../src/renderer/lib/sync';
import { clockLabel, skipRoutineItemNow, startRoutineItemTimer } from '../src/renderer/lib/routineTimer';
import { dayClockTick, logTimer } from '../src/renderer/syncRuntime';
import { briefNotes, compareVersions, newerUpdates, UPDATES } from '../src/renderer/lib/changelog';
import { UpdatesList } from '../src/renderer/pages/UpdatesPage';

/** A local time, as on the clock of the computer. */
const at = (date: string, time: string) => {
  const [y, m, d] = date.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, min);
};
const withEnd = (time: string | null, openDay?: string) => {
  const data = createDefaultData();
  data.settings.endDayManually = true;
  if (time) data.settings.dayEndTime = time;
  if (openDay) data.settings.openDay = openDay;
  return data;
};

describe('days that end at a set time', () => {
  it('a morning time ends the night before, an evening time that same day', () => {
    expect(dayEndsAt('2026-12-27', '06:00')).toEqual(at('2026-12-28', '06:00'));
    expect(dayEndsAt('2026-12-31', '00:00')).toEqual(at('2027-01-01', '00:00'));
    expect(dayEndsAt('2026-12-27', '22:30')).toEqual(at('2026-12-27', '22:30'));
    expect(dateAt(at('2026-12-28', '05:59'), '06:00')).toBe('2026-12-27');
    expect(dateAt(at('2026-12-28', '06:00'), '06:00')).toBe('2026-12-28');
    expect(dateAt(at('2026-12-27', '22:29'), '22:30')).toBe('2026-12-27');
    expect(dateAt(at('2026-12-27', '22:30'), '22:30')).toBe('2026-12-28');
  });

  it('ends the day at 6 in the morning, not at midnight', () => {
    const data = withEnd('06:00', '2026-12-27');
    expect(autoEndDay(data, at('2026-12-27', '23:00'))).toBeNull();
    expect(autoEndDay(data, at('2026-12-28', '05:59'))).toBeNull();
    expect(currentDate(data.settings, '2026-12-28')).toBe('2026-12-27');
    expect(autoEndDay(data, at('2026-12-28', '06:00'))).toBe('2026-12-28');
    expect(data.settings).toMatchObject({ openDay: '2026-12-28', endedDay: '2026-12-27' });
    expect(autoEndDay(data, at('2026-12-28', '06:01'))).toBeNull();
  });

  it('catches up when the app was closed for days', () => {
    const data = withEnd('06:00', '2026-12-20');
    expect(autoEndDay(data, at('2026-12-28', '03:00'))).toBe('2026-12-27');
    expect(currentDate(data.settings, '2026-12-28')).toBe('2026-12-27');
  });

  it('an evening time moves on to tomorrow', () => {
    const data = withEnd('22:00', '2026-12-27');
    expect(autoEndDay(data, at('2026-12-27', '22:00'))).toBe('2026-12-28');
    expect(currentDate(data.settings, '2026-12-27')).toBe('2026-12-28');
    expect(autoEndDay(data, at('2026-12-28', '10:00'))).toBeNull();
  });

  it('a day ended earlier with the button stays ended', () => {
    const data = withEnd('06:00', '2026-12-27');
    expect(canEndDay(data.settings, '2026-12-27')).toBe(true);
    endDay(data, '2026-12-27');
    expect(data.settings.openDay).toBe('2026-12-28');
    expect(autoEndDay(data, at('2026-12-27', '23:30'))).toBeNull();
    expect(autoEndDay(data, at('2026-12-28', '05:00'))).toBeNull();
    expect(autoEndDay(data, at('2026-12-28', '06:00'))).toBeNull();
    expect(autoEndDay(data, at('2026-12-29', '06:00'))).toBe('2026-12-29');
  });

  it('a day that ended by itself can be reopened, and ends again a day later', () => {
    const data = withEnd('06:00', '2026-12-27');
    autoEndDay(data, at('2026-12-28', '06:00'));
    expect(reopenDay(data, '2026-12-28', at('2026-12-28', '06:20'))).toBe(true);
    expect(data.settings.openDay).toBe('2026-12-27');
    expect(autoEndDay(data, at('2026-12-28', '09:00'))).toBeNull();
    expect(currentDate(data.settings, '2026-12-28')).toBe('2026-12-27');
    expect(autoEndDay(data, at('2026-12-29', '06:00'))).toBe('2026-12-29');
    expect(data.settings.keptDay).toBeUndefined();
  });

  it('a day reopened before its time still ends on time', () => {
    const data = withEnd('06:00', '2026-12-27');
    endDay(data, '2026-12-27');
    expect(reopenDay(data, '2026-12-27', at('2026-12-27', '23:00'))).toBe(true);
    expect(data.settings.keptDay).toBeUndefined();
    expect(autoEndDay(data, at('2026-12-28', '06:00'))).toBe('2026-12-28');
  });

  it('switching between the three ways keeps the day that is open', () => {
    const data = withEnd(null, '2026-12-27');
    expect(dayEndMode(data.settings)).toBe('button');
    expect(dueDay(data.settings, at('2026-12-28', '12:00'))).toBeNull();
    // 2 in the night: the 27th goes on.
    setDayEnd(data, 'time', '06:00', at('2026-12-28', '02:00'));
    expect(dayEndMode(data.settings)).toBe('time');
    expect(data.settings.openDay).toBe('2026-12-27');
    setDayEnd(data, 'midnight', '06:00', at('2026-12-28', '02:00'));
    expect(dayEndMode(data.settings)).toBe('midnight');
    expect(currentDate(data.settings, '2026-12-28')).toBe('2026-12-28');
    setDayEnd(data, 'time', '06:00', at('2026-12-28', '02:00'));
    expect(currentDate(data.settings, '2026-12-28')).toBe('2026-12-27');
    setDayEnd(data, 'button', '06:00', at('2026-12-28', '02:00'));
    expect(data.settings).toMatchObject({ endDayManually: true, openDay: '2026-12-27' });
    expect(data.settings.dayEndTime).toBeUndefined();
    // Its time is over already: the next day starts right away.
    setDayEnd(data, 'time', '06:00', at('2026-12-28', '10:00'));
    expect(data.settings).toMatchObject({ openDay: '2026-12-28', endedDay: '2026-12-27' });
  });

  it('forgets a time that is not one', () => {
    for (const bad of ['25:00', '6', '', 7, null]) {
      const data = withEnd(null);
      (data.settings as any).dayEndTime = bad;
      expect(normalizeData(data).settings.dayEndTime).toBeUndefined();
    }
    expect(normalizeData(withEnd('06:00')).settings.dayEndTime).toBe('06:00');
  });

  const player = (name: string, teamNum: number) => ({ name, teamNum, primaryId: `Epic|${name}|0`, score: 100, goals: 1, assists: 0, saves: 0, shots: 1 }) as any;
  const match = (ended: Date, guid: string): LiveMatchResult => ({
    guid,
    endedAt: ended.toISOString(),
    playlistId: 11,
    winnerTeamNum: 0,
    leftEarly: false,
    overtime: false,
    teams: [{ teamNum: 0, score: 3 }, { teamNum: 1, score: 1 }],
    players: [player('Tester', 0), player('Other', 1)],
    localPlayer: { name: 'Tester', primaryId: 'Epic|Tester|0', teamNum: 0 },
  });

  it('games go to the right day, also the first one after the time', () => {
    const data = withEnd('06:00', '2026-12-27');
    data.accounts = [];
    createSeason(data, 25, '2026-12-14');
    const games = (date: string) => data.seasons[0].days.find((d) => d.date === date)!.entries.reduce((n, e) => n + (e.amount ?? 0), 0);
    expect(applyLiveMatch(data, match(at('2026-12-28', '01:30'), 'A')).logged).toBe(true);
    expect([games('2026-12-27'), games('2026-12-28')]).toEqual([1, 0]);
    expect(applyLiveMatch(data, match(at('2026-12-28', '06:05'), 'B')).logged).toBe(true);
    expect([games('2026-12-27'), games('2026-12-28')]).toEqual([1, 1]);
    expect(data.settings).toMatchObject({ openDay: '2026-12-28', endedDay: '2026-12-27' });
  });

  it('the app ends it while it is open, and says so once', () => {
    const data = withEnd('06:00', '2026-12-27');
    createSeason(data, 25, '2026-12-14');
    const toasts: any[] = [];
    store.s.state = { data, toast: (t: any) => toasts.push(t), mutate: (fn: any) => void (fn(data), (store.s.state.data = data)) };
    dayClockTick(at('2026-12-28', '05:59'));
    expect(toasts).toHaveLength(0);
    dayClockTick(at('2026-12-28', '06:00'));
    dayClockTick(at('2026-12-28', '06:01'));
    expect(toasts).toHaveLength(1);
    expect(toasts[0].title).toBe('New day: Day 15');
  });
});

describe('the timer of a training that was skipped', () => {
  let started: TimerStart[];
  let toasts: any[];
  let svc: TimerService;
  let done: TimerCompletion[];

  function setup(items: any[] = [{ activityId: 'act-freeplay', minutes: 15 }, { activityId: 'act-rings', minutes: 10 }]) {
    const data: AppData = createDefaultData();
    data.settings.timerSound = false;
    data.settings.systemNotifications = false;
    data.settings.endDayManually = false;
    data.activities.push({ id: 'act-rings', sectionId: 'sec-training', name: 'Rings', defaultMeasure: 'time', order: 9, createdAt: '' });
    const season = createSeason(data, 25, '2026-12-14');
    const day = season.days.find((d) => d.date === '2026-12-27')!;
    const dr = startRoutineOnDay(day, createRoutine(data, 'Warm-up', items));
    store.s.state = {
      data,
      timer: null,
      maps: EMPTY_MAPS,
      liveStatus: { state: 'waiting' },
      prompt: null,
      toast: (t: any) => toasts.push(t),
      mutate: (fn: (d: AppData) => void) => {
        const draft = structuredClone(store.s.state.data);
        fn(draft);
        store.useStore.setState({ data: draft });
      },
    };
    const ref = (i: number) => ({ seasonId: season.id, dayId: day.id, dayRoutineId: dr.id, itemId: dr.items[i].id });
    const today = () => store.s.state.data.seasons[0].days.find((d: any) => d.id === day.id);
    const item = (i: number) => today().routines[0].items[i];
    const minutes = (id: string) => today().entries.find((e: any) => e.activityId === id)?.minutes ?? 0;
    return { ref, today, item, minutes };
  }
  const settle = async () => {
    for (let i = 0; i < 5; i++) await vi.advanceTimersByTimeAsync(0);
  };

  beforeEach(() => {
    vi.useFakeTimers({ now: at('2026-12-27', '18:00') });
    started = [];
    toasts = [];
    done = [];
    store.s.subs = [];
    svc = new TimerService({
      onState: (t) => store.useStore.setState({ timer: t }),
      onComplete: (c) => {
        done.push(c);
        logTimer(c);
      },
    });
    (globalThis as any).window = {
      rlj: {
        platform: 'linux',
        timerStart: async (s: TimerStart) => (started.push(s), svc.start(s)),
        timerControl: async (a: any) => svc.control(a, 'app'),
        timerGet: async () => svc.get(),
        notify: () => undefined,
        setOverlayPrompt: async () => undefined,
        setSkippable: () => undefined,
        mapsLoad: async () => undefined,
        mapsCancel: async () => undefined,
        overlayClose: async () => false,
      },
    };
  });
  afterEach(() => {
    svc.control('cancel', 'app');
    vi.useRealTimers();
  });

  it('goes on at 7:43 of 15 when the routine comes back to it', async () => {
    const { ref, item, minutes, today } = setup();
    await startRoutineItemTimer(ref(0), false);
    await vi.advanceTimersByTimeAsync((15 * 60 - (7 * 60 + 43)) * 1000); // 7:43 left
    expect(await skipRoutineItemNow(ref(0))).toBe(true);
    await settle();
    // What was trained is on the day (7m 17s → 7 min), and the clock is kept.
    expect(minutes('act-freeplay')).toBe(7);
    expect(item(0).done).toBeFalsy();
    expect(clockLabel(today(), item(0))).toBe('7:43 left');
    expect(toasts.at(-1).body).toContain('7:43 left');
    // The next training runs to the end; the skipped one is set up at 7:43.
    expect(store.s.state.timer).toMatchObject({ activityId: 'act-rings', durationMs: 600_000 });
    svc.control('resume', 'app');
    await vi.advanceTimersByTimeAsync(600_000);
    svc.control('finish', 'app');
    await settle();
    const t = store.s.state.timer as TimerState;
    expect(t).toMatchObject({ activityId: 'act-freeplay', durationMs: 900_000, ready: true, accumulatedMs: 437_000 });
    expect(remainingMs(t)).toBe(463_000); // 7:43 of 15:00
    svc.control('resume', 'app');
    await vi.advanceTimersByTimeAsync(462_000);
    expect(store.s.state.timer.endedAt).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2_000);
    svc.control('finish', 'app');
    await settle();
    expect(minutes('act-freeplay')).toBe(15); // not 15 + 7
    expect(item(0)).toMatchObject({ done: true });
    expect(item(0).clock).toBeUndefined();
  });

  it('skipped again and again, it keeps its place and nothing is counted twice', async () => {
    const { ref, item, minutes } = setup();
    let clock = 0;
    for (const seconds of [100, 100, 100, 20]) {
      await startRoutineItemTimer(ref(0), false);
      svc.control('resume', 'app');
      await vi.advanceTimersByTimeAsync(seconds * 1000);
      clock += seconds;
      await skipRoutineItemNow(ref(0));
      await settle();
      expect(item(0).clock.elapsedMs).toBe(clock * 1000);
      expect(minutes('act-freeplay')).toBe(Math.max(1, Math.round(clock / 60)));
      svc.control('cancel', 'app');
      await settle();
    }
    await startRoutineItemTimer(ref(0), false);
    svc.control('resume', 'app');
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    svc.control('finish', 'app');
    await settle();
    expect(minutes('act-freeplay')).toBe(15);
  });

  it('also when it was stopped early, even within the first seconds', async () => {
    const { ref, item, minutes } = setup();
    await startRoutineItemTimer(ref(0), false);
    svc.control('resume', 'app');
    await vi.advanceTimersByTimeAsync(20_000);
    svc.control('finish', 'app');
    await settle();
    expect(minutes('act-freeplay')).toBe(0);
    expect(item(0).clock).toMatchObject({ elapsedMs: 20_000, durationMs: 900_000, logged: 0 });
    svc.control('cancel', 'app');
    await startRoutineItemTimer(ref(0), false);
    expect(store.s.state.timer).toMatchObject({ accumulatedMs: 20_000 });
    svc.control('resume', 'app');
    await vi.advanceTimersByTimeAsync(280_000);
    svc.control('finish', 'app');
    await settle();
    expect(minutes('act-freeplay')).toBe(5);
    expect(item(0).clock).toMatchObject({ elapsedMs: 300_000, logged: 5 });
  });

  it('a cancelled timer leaves the place it had before', async () => {
    const { ref, item, today } = setup();
    await startRoutineItemTimer(ref(0), false);
    await vi.advanceTimersByTimeAsync(437_000);
    await skipRoutineItemNow(ref(0));
    await settle();
    await startRoutineItemTimer(ref(0), false);
    svc.control('resume', 'app');
    await vi.advanceTimersByTimeAsync(60_000);
    svc.control('cancel', 'app');
    await settle();
    expect(clockLabel(today(), item(0))).toBe('7:43 left');
  });

  it('a stopwatch goes on as well', async () => {
    const { ref, item, minutes, today } = setup([{ activityId: 'act-freeplay', kind: 'stopwatch', minutes: 0 }, { activityId: 'act-rings', minutes: 10 }]);
    await startRoutineItemTimer(ref(0), false);
    await vi.advanceTimersByTimeAsync(200_000);
    await skipRoutineItemNow(ref(0));
    await settle();
    expect(itemKind(item(0))).toBe('stopwatch');
    expect(clockLabel(today(), item(0))).toBe('at 3:20');
    svc.control('cancel', 'app');
    await startRoutineItemTimer(ref(0), false);
    svc.control('resume', 'app');
    await vi.advanceTimersByTimeAsync(400_000);
    svc.control('finish', 'app');
    await settle();
    expect(minutes('act-freeplay')).toBe(10);
  });

  it('moves along with what is logged or removed in the meantime', () => {
    const data = createDefaultData();
    const season = createSeason(data, 25, '2026-12-14');
    const day = season.days[0];
    const dr = startRoutineOnDay(day, createRoutine(data, 'R', [{ activityId: 'act-freeplay', minutes: 15 }, { activityId: 'act-freeplay', minutes: 5 }]));
    const [a] = dr.items;
    skipRoutineItem(day, dr.id, a.id, 7);
    keepRoutineClock(day, dr.id, a.id, { elapsedMs: 437_000, durationMs: 900_000, logged: 7 });
    expect(routineClock(day, a)).toEqual({ durationMs: 900_000, elapsedMs: 437_000, loggedMinutes: 7 });
    // 3 minutes added by hand: 3 minutes less on the clock.
    addToDay(day, { activityId: 'act-freeplay', measure: 'time', minutes: 3 } as any);
    expect(routineItemState(day, a.id).progress).toBe(10);
    expect(routineClock(day, a)).toEqual({ durationMs: 900_000, elapsedMs: 617_000, loggedMinutes: 10 });
    // The entry deleted: the item starts from the beginning again (17 s were never logged).
    day.entries = [];
    a.loggedMinutes = 0;
    expect(routineClock(day, a)).toMatchObject({ elapsedMs: 17_000, loggedMinutes: 0 });
    completeRoutineItem(day, dr.id, a.id, undefined as any);
    expect(a.clock).toBeUndefined();
    undoRoutineItem(day, dr.id, a.id);
    expect(routineClock(day, a)).toBeNull();
    expect(nextRoutineItem(day, day.routines![0])?.id).toBeDefined();
  });

  it('drops a damaged clock when the journal is loaded', () => {
    const data = createDefaultData();
    const season = createSeason(data, 25, '2026-12-14');
    const dr = startRoutineOnDay(season.days[0], createRoutine(data, 'R', [{ activityId: 'act-freeplay', minutes: 15 }, { activityId: 'act-freeplay', minutes: 5 }]));
    dr.items[0].clock = { elapsedMs: 1000, durationMs: 900_000, logged: 0, progress: 0 };
    (dr.items[1] as any).clock = { elapsedMs: 'x' };
    const items = normalizeData(JSON.parse(JSON.stringify(data))).seasons[0].days[0].routines![0].items;
    expect(items[0].clock).toEqual({ elapsedMs: 1000, durationMs: 900_000, logged: 0, progress: 0 });
    expect(items[1].clock).toBeUndefined();
  });

  it('a resumed timer that waits for the game says so, and logs only what is new', () => {
    const t = svc.start({ activityId: 'a', label: '', activityName: 'A', seasonId: 's', dayId: 'd', date: '2026-12-27', durationMs: 900_000, resume: { elapsedMs: 437_000, loggedMinutes: 7 } } as TimerStart);
    expect(isWaitingForGame({ ...t, startedAt: null, pausedBy: 'away' })).toBe(true);
    expect(isWaitingForGame({ ...t, startedAt: null, pausedBy: 'away', accumulatedMs: 440_000 })).toBe(false);
    expect(earlyMinutes(t)).toBe(0);
    expect(earlyMinutes(t, Date.now() + 120_000)).toBe(2);
    expect(fullMinutes(t)).toBe(8);
  });
});

describe('moving trainings', () => {
  function setup() {
    const data = createDefaultData();
    const training = data.sections.find((s) => s.id === 'sec-training')!;
    const mech = createSection(data, 'Mechanics', '#fff', training.id);
    const air = createSection(data, 'Air', '#fff', mech.id);
    const add = (id: string, name: string, sectionId: string, order: number) => data.activities.push({ id, name, sectionId, order, defaultMeasure: 'time', createdAt: '' });
    add('a1', 'Air dribbles', training.id, 10);
    add('a2', 'Flicks', training.id, 11);
    add('a3', 'Flicks', air.id, 0);
    return { data, training: training.id, mech: mech.id, air: air.id };
  }

  it('into a section, out of it again, and to a place in the list', () => {
    const { data, training, mech, air } = setup();
    const season = createSeason(data, 25, '2026-12-14');
    addToDay(season.days[0], { activityId: 'a1', measure: 'time', minutes: 20 } as any);
    expect(moveActivityTo(data, 'a1', mech)).toBe(true);
    expect(activityById(data, 'a1')!.sectionId).toBe(mech);
    expect(season.days[0].entries[0]).toMatchObject({ activityId: 'a1', minutes: 20 });
    expect(sectionActivities(data, training).map((a) => a.order)).toEqual(sectionActivities(data, training).map((_, i) => i));
    expect(moveActivityTo(data, 'a1', air, 0)).toBe(true);
    expect(sectionActivities(data, air).map((a) => a.id)).toEqual(['a1', 'a3']);
    expect(moveActivityTo(data, 'a1', training)).toBe(true);
    expect(sectionActivities(data, training).at(-1)!.id).toBe('a1');
  });

  it('not where one with the same name is, nor between games and trainings', () => {
    const { data, air } = setup();
    expect(activityTargets(data, 'a2').find((t) => t.section.id === air)).toMatchObject({ taken: true });
    expect(moveActivityTo(data, 'a2', air)).toBe(false);
    const games = data.sections.find((s) => s.kind === 'games')!;
    expect(moveActivityTo(data, 'a1', games.id)).toBe(false);
    const game = data.activities.find((a) => a.sectionId === games.id)!;
    expect(activityTargets(data, game.id).every((t) => t.section.kind === 'games')).toBe(true);
  });

  it('game modes in a section inside Games still get their games', () => {
    const { data } = setup();
    const games = data.sections.find((s) => s.kind === 'games')!;
    const sub = createSection(data, 'Ranked', '#fff', games.id);
    const mode = data.activities.find((a) => a.sectionId === games.id && a.key)!;
    expect(moveActivityTo(data, mode.id, sub.id)).toBe(true);
    const n = data.activities.length;
    expect(findOrCreateActivity(data, games.id, mode.name, 'amount', mode.key).id).toBe(mode.id);
    expect(data.activities).toHaveLength(n);
  });

  it('a whole section moves into another one, never into itself', () => {
    const { data, training, mech, air } = setup();
    const other = data.sections.find((s) => s.kind !== 'games' && s.kind !== 'training' && !s.parentId);
    expect(sectionTargets(data, mech).some((t) => [mech, air, training].includes(t.section.id))).toBe(false);
    expect(moveSectionTo(data, mech, air)).toBe(false);
    expect(moveSectionTo(data, air, training)).toBe(true);
    expect(sectionById(data, air)!.parentId).toBe(training);
    if (other) {
      expect(moveSectionTo(data, mech, other.id)).toBe(true);
      expect(sectionById(data, mech)!.kind).toBe(other.kind);
    }
    expect(sectionTargets(data, training)).toEqual([]); // the built-in ones stay
  });
});

describe('the list of updates', () => {
  it('has every update once, the newest first, with a date and something to say', () => {
    const seen = new Set<string>();
    for (const u of UPDATES) {
      const key = `${u.app ?? ''} ${u.version}`;
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
      expect(u.version).toMatch(/^\d+\.\d+\.\d+$/);
      if (compareVersions(u.version, '1.51.0') <= 0) expect(u.date, key).toMatch(/^2026-1[12]-\d\d$/);
      expect(u.changes.length).toBeGreaterThan(0);
      for (const c of u.changes) expect(c.length, `${key}: ${c}`).toBeLessThan(140);
    }
    const dates = UPDATES.map((u) => u.date).filter(Boolean) as string[];
    expect(dates).toEqual([...dates].sort().reverse());
    for (const app of ['classic', 'newpath'] as const) {
      const versions = UPDATES.filter((u) => !u.app || u.app === app).map((u) => u.version);
      expect(versions).toEqual([...versions].sort(compareVersions).reverse());
    }
  });

  it('knows every version that has release notes', () => {
    const known = new Set(UPDATES.map((u) => u.version));
    // Never published on their own.
    const skipped = ['1.2.1', '1.31.0'];
    const files = readdirSync('release-notes').map((f) => /^v(.+)\.md$/.exec(f)?.[1]).filter(Boolean) as string[];
    expect(files.filter((v) => !known.has(v) && !skipped.includes(v))).toEqual([]);
  });

  it('takes later updates from their release notes', () => {
    const notes = {
      '../../../release-notes/v1.49.0.md': '- **Old:** thing.',
      '../../../release-notes/v9.1.0.md': "## What's new\r\n\r\n- **MVP of the day:** The leaderboard has a new **Today** section. It shows more.\r\n  - a detail\r\n- **Choose your friend once for a whole session.** No more marking.\r\n- Plain words here. And more.\r\n\r\n<!-- 2027-01-02 -->\r\n",
      '../../../release-notes/v9.0.0.md': '- **Bold**',
      '../../../release-notes/v9.2.0.md': 'No points at all',
    };
    expect(newerUpdates(notes, '1.50.0')).toEqual([
      { version: '9.1.0', date: '2027-01-02', changes: ['MVP of the day: the leaderboard has a new Today section', 'Choose your friend once for a whole session', 'Plain words here'] },
      { version: '9.0.0', changes: ['Bold'] },
    ]);
    expect(briefNotes(readFileSync('release-notes/v1.49.0.md', 'utf8')).length).toBeGreaterThan(5);
  });

  it('draws the page, without versions this app does not have yet', () => {
    const html = renderToStaticMarkup(createElement(UpdatesList, { version: '1.50.0', which: 'all', onWhich: () => undefined }));
    expect(html).toContain('You have this');
    expect(html).not.toContain('<b>1.51.0</b>');
    expect(html).toContain('MVP of the day on the leaderboard');
    expect(renderToStaticMarkup(createElement(UpdatesList, { version: '1.50.0', which: 'classic', onWhich: () => undefined }))).not.toContain('Journeyman');
  });
});

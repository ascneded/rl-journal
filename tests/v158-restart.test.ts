// 1.58: Restart puts a timer back to its start, waiting until the user starts it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const userData = mkdtempSync(join(tmpdir(), 'rlj-restart-'));
vi.mock('electron', () => ({ app: { getPath: () => userData } }));
vi.mock('../src/main/log', () => ({ log: () => undefined }));

import { createDefaultData, normalizeData } from '../src/renderer/lib/journal';
import { TimerService } from '../src/main/timer';
import { canRestart, displayMs, isReady, isRunning, type TimerCompletion, type TimerStart } from '../src/shared/timer';

const BASE: TimerStart = {
  activityId: 'a', label: 'Flicks', activityName: 'Flicks', seasonId: 's', dayId: 'd', date: '2026-12-29', durationMs: 600_000,
  routine: { dayRoutineId: 'r', itemId: 'i' },
};

it('the button is off until it is turned on', () => {
  expect(createDefaultData().settings.timerRestart).toBe(false);
  const old = createDefaultData();
  delete (old.settings as any).timerRestart;
  expect(normalizeData(old).settings.timerRestart).toBe(false);
  old.settings.timerRestart = true;
  expect(normalizeData(old).settings.timerRestart).toBe(true);
});

describe('restarting a timer', () => {
  let done: TimerCompletion[];
  let svc: TimerService;
  beforeEach(() => {
    vi.useFakeTimers();
    done = [];
    svc = new TimerService({ onState: () => undefined, onComplete: (c) => done.push(c) });
  });
  afterEach(() => {
    svc.control('cancel');
    vi.useRealTimers();
  });

  it('goes back to the full time and waits; then runs its whole length', () => {
    svc.start(BASE);
    vi.advanceTimersByTime(20_000);
    const t = svc.control('restart')!;
    expect(isReady(t)).toBe(true);
    expect(t.routine).toEqual(BASE.routine);
    vi.advanceTimersByTime(3_600_000);
    expect(displayMs(svc.get()!)).toBe(600_000);
    expect(done).toEqual([]);
    svc.control('restart', 'overlay'); // the same press arriving twice
    expect(isReady(svc.get())).toBe(true);
    svc.control('toggle');
    vi.advanceTimersByTime(599_000);
    expect(isRunning(svc.get()!)).toBe(true);
    vi.advanceTimersByTime(2_000);
    svc.control('finish');
    expect(done.map((c) => c.minutes)).toEqual([10]);
  });

  it('one paused for being out of the game does not start by itself', () => {
    svc.start(BASE);
    vi.advanceTimersByTime(5_000);
    svc.pauseAway(Date.now());
    svc.control('restart');
    svc.resumeAway();
    expect(isRunning(svc.get()!)).toBe(false);
    expect(displayMs(svc.get()!)).toBe(600_000);
  });

  it('a stopwatch goes back to 0, a training left halfway to where it was', () => {
    svc.start({ ...BASE, mode: 'up', durationMs: 0 });
    vi.advanceTimersByTime(90_000);
    expect(displayMs(svc.control('restart')!)).toBe(0);
    svc.start({ ...BASE, resume: { elapsedMs: 240_000, loggedMinutes: 4 } });
    vi.advanceTimersByTime(30_000);
    expect(displayMs(svc.control('restart')!)).toBe(360_000);
  });

  it('leaves amounts, finished timers and Free Play tracking alone', () => {
    const count = svc.start({ ...BASE, mode: 'count', durationMs: 0, amount: 50 });
    expect(svc.control('restart')).toEqual(count);
    svc.start({ ...BASE, durationMs: 60_000 });
    vi.advanceTimersByTime(61_000);
    expect(canRestart(svc.get())).toBe(false);
    expect(svc.control('restart')!.endedAt).toBeTruthy();
    svc.control('finish');
    svc.start({ ...BASE, mode: 'up', durationMs: 0, follows: 'freeplay', elapsedMs: 60_000 });
    vi.advanceTimersByTime(5_000);
    expect(canRestart(svc.get())).toBe(false);
  });
});

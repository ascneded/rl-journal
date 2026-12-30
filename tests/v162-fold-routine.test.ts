// 1.62: a finished routine folds to one line on the day page.
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

vi.hoisted(() => {
  (globalThis as any).window ??= { addEventListener: () => undefined };
});

import { DayRoutines } from '../src/renderer/components/DayRoutines';
import { completeRoutineItem, createDefaultData, createRoutine, createSeason, findOrCreateActivity, startRoutineOnDay, undoRoutineItem } from '../src/renderer/lib/journal';
import { useStore } from '../src/renderer/store';

function setup() {
  const data = createDefaultData();
  const names = ['air roll right', 'dribbling', 'air dribble'];
  const routine = createRoutine(data, 'current daily', names.map((n) => ({ activityId: findOrCreateActivity(data, 'sec-training', n, 'time').id, minutes: 15 })));
  const season = createSeason(data, 25, '2026-12-09', 30);
  const day = season.days[0];
  const dr = startRoutineOnDay(day, routine);
  const html = (timer: unknown = null) => {
    const s = { data, timer } as any;
    useStore.setState(s);
    Object.assign(useStore.getInitialState(), s);
    return renderToStaticMarkup(createElement(DayRoutines, { season, day }));
  };
  return { day, dr, html };
}

describe('a finished routine', () => {
  it('shows its whole list until the last training is done, then only its top line', () => {
    const { day, dr, html } = setup();
    completeRoutineItem(day, dr.id, dr.items[0].id);
    completeRoutineItem(day, dr.id, dr.items[1].id);
    expect(html()).toContain('air roll right');
    expect(html()).toContain('Auto-next');
    expect(html()).not.toContain('routine-toggle');
    completeRoutineItem(day, dr.id, dr.items[2].id);
    const done = html();
    expect(done).toContain('current daily');
    expect(done).toContain('3/3');
    expect(done).toContain('Done');
    expect(done).toContain('aria-expanded="false"');
    expect(done).not.toContain('air roll right');
    expect(done).not.toContain('Auto-next');
  });

  it('opens again by itself when a training is unticked', () => {
    const { day, dr, html } = setup();
    for (const i of dr.items) completeRoutineItem(day, dr.id, i.id);
    undoRoutineItem(day, dr.id, dr.items[1].id);
    expect(html()).toContain('air roll right');
  });
});

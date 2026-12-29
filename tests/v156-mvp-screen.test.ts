// 1.56: the MVP screen waits until you've really seen it.
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { nextMvpScreen } from '../src/renderer/lib/leaderboard';
import { mvpDeadline } from '../src/shared/leaderboard';
import { createDefaultData, normalizeData } from '../src/renderer/lib/journal';
import { MvpScreen } from '../src/renderer/components/MvpPopup';

vi.hoisted(() => {
  (globalThis as any).window ??= { addEventListener: () => undefined };
});

const win = (date: string) => ({ date, minutes: 147, games: 19, points: 280 });
const wins = { won: [win('2026-12-28'), win('2026-12-27')], total: 2 };

it('decides at 8:00 on the owner\'s clock, in winter and in summer', () => {
  expect(new Date(mvpDeadline('2026-12-28')).toISOString()).toBe('2026-12-29T06:00:00.000Z');
  expect(new Date(mvpDeadline('2027-07-01')).toISOString()).toBe('2027-07-02T05:00:00.000Z');
});

describe('the MVP screen', () => {
  it('shows every win you have not closed yet, oldest first, each with its own count', () => {
    expect(nextMvpScreen(null, undefined)).toBeNull();
    expect(nextMvpScreen({ won: [], total: 0 }, undefined)).toBeNull();
    expect(nextMvpScreen(wins, undefined)).toMatchObject({ win: { date: '2026-12-27' }, total: 1 });
    expect(nextMvpScreen(wins, '2026-12-27')).toMatchObject({ win: { date: '2026-12-28' }, total: 2 });
    expect(nextMvpScreen(wins, '2026-12-28')).toBeNull();
  });

  it('comes for a win that only got its notification (before 1.56), and what you closed is kept', () => {
    const data = createDefaultData();
    data.settings.mvpSeen = '2026-12-27';
    let s = normalizeData(structuredClone(data)).settings;
    expect(nextMvpScreen(wins, s.mvpShown)).toMatchObject({ win: { date: '2026-12-27' } });
    data.settings.mvpShown = '2026-12-28';
    s = normalizeData(structuredClone(data)).settings;
    expect(nextMvpScreen(wins, s.mvpShown)).toBeNull();
    (data.settings as any).mvpShown = 5;
    expect(normalizeData(data).settings.mvpShown).toBeUndefined();
  });

  it('congratulates you', () => {
    const html = renderToStaticMarkup(createElement(MvpScreen, { win: win('2026-12-28'), total: 2, name: 'Sam', onClose: () => undefined }));
    for (const t of ['Congratulations!', 'You were the MVP of the day', 'Sam', '280 points', '2 times']) expect(html).toContain(t);
  });
});

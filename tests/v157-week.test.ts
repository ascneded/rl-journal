// 1.57: the strongest week and the MVP of the week.
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { today, week } from '../server/worker';
import { lbWeek, type LbWeek } from '../src/shared/leaderboard';
import { weekStart } from '../src/renderer/lib/dates';
import { nextMvpScreen } from '../src/renderer/lib/leaderboard';
import { createDefaultData, normalizeData } from '../src/renderer/lib/journal';
import { WeekView } from '../src/renderer/components/WeekBoard';
import { WeekScreen } from '../src/renderer/components/MvpPopup';
import { online, pc, type Online } from './leaderboardOnline';

vi.hoisted(() => {
  (globalThis as any).window ??= { addEventListener: () => undefined };
});

const W1 = '2026-12-28';
const W2 = '2027-01-04';
/** A player on the board; `open` = the day they're on. */
function player(o: Online, id: string, days: Record<string, [number, number]>, open: string, seen = '2027-01-03T20:00:00.000Z') {
  o.db.prepare('INSERT INTO players (id, name, name_key, joined_at, updated_at) VALUES (?1, ?1, ?1, ?2, ?3) ON CONFLICT (id) DO UPDATE SET updated_at = excluded.updated_at').run(id, '2026-12-01', seen);
  for (const [date, [minutes, games]] of Object.entries(days)) o.db.prepare('INSERT OR REPLACE INTO days VALUES (?, ?, ?, ?, 0, 0)').run(id, date, minutes, games);
  o.db.prepare('INSERT OR REPLACE INTO open_days VALUES (?, ?, NULL)').run(id, open);
}
const look = (o: Online, id: string, date: string, now: string) => week(id, { date }, o.env, Date.parse(now));

describe('the week', () => {
  it('runs from Monday to Sunday, like in the rest of the app', () => {
    for (const d of ['2026-12-27', W1, '2027-01-01', '2027-01-03', W2]) expect(lbWeek(d)).toBe(weekStart(d));
  });

  it('adds up everything from Monday to Sunday, best first', async () => {
    const o = online();
    player(o, 'ann', { '2026-12-27': [900, 90], [W1]: [60, 1], '2026-12-30': [40, 2] }, '2026-12-30');
    player(o, 'bob', { [W1]: [200, 0] }, '2026-12-30');
    player(o, 'me', {}, '2026-12-30');
    const w = await look(o, 'me', '2026-12-30', '2026-12-30T18:00:00Z');
    expect(w.date).toBe(W1);
    expect(w.rows.map((r) => [r.name, r.points, r.days, r.me])).toEqual([['bob', 200, 1, false], ['ann', 121, 2, false], ['me', 0, 0, true]]);
    expect(w).toMatchObject({ won: [], total: 0 });
    // The days before the first week never get an MVP of the week.
    expect(w.last).toBeUndefined();
  });

  it('gets its MVP once everyone has ended Sunday', async () => {
    const o = online();
    player(o, 'ann', { [W1]: [100, 0], '2027-01-03': [50, 2] }, W2);
    player(o, 'bob', { '2027-01-02': [140, 0] }, '2027-01-03');
    expect(await look(o, 'ann', W2, '2027-01-04T01:00:00Z')).toMatchObject({ date: W2, last: { name: 'ann', final: false }, won: [] });
    player(o, 'bob', {}, W2);
    const w = await look(o, 'ann', W2, '2027-01-04T01:10:00Z');
    expect(w).toMatchObject({ last: { date: W1, name: 'ann', me: true, final: true, days: 2, points: 164 }, won: [{ date: W1, points: 164, perDay: [100, 0, 0, 0, 0, 0, 64] }], total: 1 });
    // Changed afterwards: the reward stays where it is.
    player(o, 'bob', { '2027-01-02': [900, 0] }, W2);
    expect((await look(o, 'bob', W2, '2027-01-04T12:00:00Z')).last).toMatchObject({ name: 'ann' });
    expect((await today('ann', { date: W2 }, o.env, Date.parse('2027-01-04T12:00:00Z'))).rows[0]).toMatchObject({ name: 'ann', weeks: 1 });
  });

  it('is decided at 8:00 on Monday at the latest, never for hidden players, and not in the middle of a week', async () => {
    const o = online();
    player(o, 'ann', { [W1]: [100, 0] }, W2);
    player(o, 'bob', { [W1]: [90, 0] }, '2027-01-02');
    player(o, 'cheat', { [W1]: [900, 99] }, W2);
    o.db.exec("UPDATE players SET hidden = 1 WHERE id = 'cheat'");
    const n = () => o.db.prepare('SELECT COUNT(*) AS n FROM week_mvps').get()!.n;
    await look(o, 'ann', '2026-12-30', '2026-12-30T12:00:00Z');
    await look(o, 'ann', W2, '2027-01-04T05:59:00Z');
    expect(n()).toBe(0);
    expect((await look(o, 'ann', W2, '2027-01-04T06:00:00Z')).last).toMatchObject({ name: 'ann', final: true });
    expect(n()).toBe(1);
    // A week without anybody is skipped.
    player(o, 'bob', { '2027-01-12': [10, 0] }, '2027-01-18', '2027-01-17T20:00:00.000Z');
    await look(o, 'bob', '2027-01-18', '2027-01-18T12:00:00Z');
    expect(o.db.prepare('SELECT week FROM week_mvps ORDER BY week').all().map((r: any) => r.week)).toEqual([W1, '2027-01-11']);
  });

  it('works from the app, and leaving deletes it', async () => {
    const o = online();
    const { lb } = pc(o);
    await lb.join('Me');
    const day = new Date().toISOString().slice(0, 10);
    await lb.update({ level: 5, days: [{ date: day, minutes: 30, games: 1, wins: 0, losses: 0 }] });
    expect(await lb.week(day)).toMatchObject({ date: lbWeek(day), rows: [{ name: 'Me', days: 1, points: 37 }] });
    o.db.exec("INSERT INTO week_mvps VALUES ('2026-12-21', '100001', 200, 4, 3)");
    expect(await lb.player('Me')).toMatchObject({ weeks: 1 });
    await lb.leave();
    expect(o.db.prepare('SELECT COUNT(*) AS n FROM week_mvps').get()).toEqual({ n: 0 });
  });
});

describe('what it looks like', () => {
  const win = { date: W1, minutes: 900, games: 60, points: 1320, perDay: [280, 200, 0, 240, 160, 300, 140] };

  it('has a window of its own that waits until it is closed', () => {
    const html = renderToStaticMarkup(createElement(WeekScreen, { win, total: 1, name: 'Sam', onClose: () => undefined }));
    for (const t of ['Congratulations!', 'MVP of the week', 'Sam', 'Mon', 'Sun', 'A diamond now shows']) expect(html).toContain(t);
    const data = createDefaultData();
    expect(nextMvpScreen({ won: [win], total: 1 }, normalizeData(structuredClone(data)).settings.weekShown)).toMatchObject({ win: { date: W1 }, total: 1 });
    data.settings.weekShown = W1;
    expect(nextMvpScreen({ won: [win], total: 1 }, normalizeData(data).settings.weekShown)).toBeNull();
  });

  it('shows the best week, the last MVP and everyone', () => {
    const w: LbWeek = {
      date: W2, won: [], total: 2, last: { date: W1, name: 'Kes', me: false, minutes: 60, games: 1, points: 67, days: 1, final: false },
      rows: [{ name: 'Sam', level: 8, me: true, minutes: 147, games: 19, points: 280, days: 2, mvps: 1, weeks: 3 }],
    };
    const html = renderToStaticMarkup(createElement(WeekView, { week: w, onOpen: () => undefined }));
    for (const t of ['Strongest week so far', 'MVP of the week 3 times', '2 / 7', 'waiting for everyone', 'been the MVP of the week 2 times']) expect(html).toContain(t);
    expect(renderToStaticMarkup(createElement(WeekView, { week: { date: W1, rows: [], won: [], total: 0 }, onOpen: () => undefined }))).toContain('first MVP of the week is decided');
  });
});

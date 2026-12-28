// 1.50: All time from season 25 on, the order of the columns, the Day section and the MVP of the day.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { cleanDays, today } from '../server/worker';
import { LB_FROM, lbPoints, type LbRow, type LbToday } from '../src/shared/leaderboard';
import { seasonCalendar, seasonSpan } from '../src/shared/rlSeasons';
import { newMvpWins } from '../src/renderer/lib/leaderboard';
import { createDefaultData, normalizeData } from '../src/renderer/lib/journal';
import { formatDate } from '../src/renderer/lib/dates';
import { LeaderboardTable } from '../src/renderer/pages/LeaderboardPage';
import { DayView } from '../src/renderer/components/DayBoard';
import { online, pc, rows, type Online } from './leaderboardOnline';

vi.hoisted(() => {
  (globalThis as any).window ??= { addEventListener: () => undefined };
});

const d = (date: string, minutes: number, games = 0) => ({ date, minutes, games, wins: 0, losses: 0 });

describe('All time', () => {
  it('starts with season 25, also in the database script', () => {
    expect(seasonSpan(seasonCalendar(), 25)!.start).toBe(LB_FROM);
    expect(readFileSync('server/schema.sql', 'utf8')).toContain(`d.date >= '${LB_FROM}'`);
  });

  it('leaves older days out, for new scores and for the ones already there', async () => {
    const o = online();
    const { lb } = pc(o);
    await lb.join('Me');
    await lb.update({ level: 5, days: [d('2026-11-25', 0, 27), d('2026-12-08', 300, 5), d(LB_FROM, 60, 2), d('2026-12-20', 120, 3)] });
    expect((await rows(lb))[0]).toMatchObject({ hours: 3, games: 5 });
    // Totals from before 1.50, put right when the server is updated.
    o.db.exec('UPDATE players SET minutes = 9999, games = 9999, wins = 7');
    o.db.exec(readFileSync('server/schema.sql', 'utf8'));
    expect((await rows(lb))[0]).toMatchObject({ hours: 3, games: 5, wins: 0 });
  });
});

describe('the MVP of the day', () => {
  /** Players with their days straight in the database, as sent. */
  const play = (o: Online, id: string, days: ReturnType<typeof d>[], joined = '2026-12-01') => {
    o.db.prepare('INSERT OR IGNORE INTO players (id, name, name_key, joined_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(id, id, id, joined, joined);
    for (const x of days) o.db.prepare('INSERT OR REPLACE INTO days VALUES (?, ?, ?, ?, 0, 0)').run(id, x.date, x.minutes, x.games);
  };
  const at = (s: string) => Date.parse(s);
  const look = (o: Online, id: string, date: string, now: string) => today(id, { date }, o.env, at(now));

  it('counts training and ranked games together', () => {
    expect(lbPoints({ minutes: 147, games: 19 })).toBe(280);
  });

  it('shows the running day, best first, you too without anything yet', async () => {
    const o = online();
    play(o, 'ann', [d('2026-12-28', 60, 20)]);
    play(o, 'bob', [d('2026-12-28', 150, 2), d('2026-12-20', 900)]);
    play(o, 'me', []);
    const t = await look(o, 'me', '2026-12-28', '2026-12-28T18:00:00Z');
    expect(t.rows.map((r) => [r.name, r.points, r.me])).toEqual([['ann', 200, false], ['bob', 164, false], ['me', 0, true]]);
    expect(t.last).toBeUndefined();
    // Nobody can ask for older days.
    expect((await look(o, 'me', '2026-12-20', '2026-12-28T18:00:00Z')).date).toBe('2026-12-28');
  });

  it('is decided once, when the day is over everywhere', async () => {
    const o = online();
    play(o, 'ann', [d('2026-12-28', 100)]);
    play(o, 'bob', [d('2026-12-28', 90)]);
    o.db.exec("UPDATE players SET updated_at = '2026-12-28T20:00:00.000Z'");
    const early = await look(o, 'ann', '2026-12-29', '2026-12-29T11:59:00Z');
    expect(early).toMatchObject({ last: { name: 'ann', me: true, final: false, points: 100 }, won: [], total: 0 });
    expect((early.last as any).waiting.map((w: any) => w.name)).toEqual(['ann', 'bob']);
    // Played late, arrived in time.
    play(o, 'bob', [d('2026-12-28', 90, 3)]);
    expect((await look(o, 'bob', '2026-12-29', '2026-12-29T12:00:00Z'))).toMatchObject({ last: { name: 'bob', final: true }, won: [{ date: '2026-12-28', minutes: 90, games: 3, points: 111 }], total: 1 });
    // Too late: the reward stays where it is.
    play(o, 'ann', [d('2026-12-28', 900)]);
    play(o, 'new', [d('2026-12-28', 950)], '2026-12-30');
    expect((await look(o, 'ann', '2026-12-29', '2026-12-29T20:00:00Z'))).toMatchObject({ last: { name: 'bob' }, won: [] });
  });

  it('gives each day one, from the first day on, and none to hidden players or empty days', async () => {
    const o = online();
    play(o, 'ann', [d('2026-12-26', 500), d('2026-12-27', 50), d('2026-12-31', 80)]);
    play(o, 'cheat', [d('2026-12-27', 960, 150)]);
    play(o, 'tie', [d('2026-12-31', 80)], '2026-12-02');
    o.db.exec("UPDATE players SET hidden = 1 WHERE id = 'cheat'");
    const t = await look(o, 'ann', '2027-01-02', '2027-01-02T13:00:00Z');
    expect(t.won.map((w) => w.date)).toEqual(['2026-12-31', '2026-12-27']);
    expect(t.last).toBeUndefined();
  });

  it('works from the app, shows on the board and the profile, and goes when you leave', async () => {
    const o = online();
    const { lb } = pc(o);
    await lb.join('Me');
    const day = new Date().toISOString().slice(0, 10);
    await lb.update({ level: 5, days: [d(day, 30, 1)] });
    o.db.exec("INSERT INTO mvps VALUES ('2026-12-27', '100001', 200, 4)");
    const t = (await lb.today(day)) as LbToday;
    expect(t).toMatchObject({ date: day, rows: [{ name: 'Me', me: true, points: 37, mvps: 1 }], total: 1 });
    expect(JSON.stringify(t)).not.toContain('100001');
    expect((await rows(lb))[0].mvps).toBe(1);
    expect(await lb.player('Me')).toMatchObject({ mvps: 1 });
    await lb.leave();
    expect(o.db.prepare('SELECT COUNT(*) AS n FROM mvps').get()).toEqual({ n: 0 });
  });

  it('is announced once', () => {
    const won = ['2026-12-30', '2026-12-28', '2026-12-27'].map((date) => ({ date, minutes: 1, games: 0, points: 1 }));
    expect(newMvpWins(won, undefined).map((w) => w.date)).toEqual(['2026-12-27', '2026-12-28', '2026-12-30']);
    expect(newMvpWins(won, '2026-12-28').map((w) => w.date)).toEqual(['2026-12-30']);
    expect(newMvpWins(won, '2026-12-30')).toEqual([]);
    const data = createDefaultData();
    data.settings.mvpSeen = '2026-12-28';
    expect(normalizeData(structuredClone(data)).settings.mvpSeen).toBe('2026-12-28');
    (data.settings as any).mvpSeen = 5;
    expect(normalizeData(data).settings.mvpSeen).toBeUndefined();
  });

  it('still cuts impossible days down', () => {
    expect(cleanDays([d('2026-12-27', 5000, 999)], at('2026-12-27T10:00:00Z'))[0]).toMatchObject({ minutes: 960, games: 150 });
  });
});

describe('the page', () => {
  const row: LbRow = { name: 'Sam', level: 8, hours: 13, games: 192, wins: 0, losses: 0, me: true, weekMinutes: 105, weekGames: 27, seasonMinutes: 42, seasonGames: 10, mvps: 2 };
  const table = (scope: 'season' | 'all') => renderToStaticMarkup(createElement(LeaderboardTable, { rows: [row], sort: 'training', scope, onOpen: () => undefined }));
  const order = (html: string, words: string[]) => expect(words.map((w) => html.indexOf(w)).every((n, i, a) => n >= 0 && (!i || n > a[i - 1]))).toBe(true);

  it('starts the season with the last 7 days, and All time with the total', () => {
    order(table('season'), ['Last 7 days avg', 'Season avg', 'Season total', 'Training a day', '1h 45m', '>27<', '42m', '>10<', '13 h', '>192<']);
    order(table('all'), ['All time total', 'Last 7 days avg', 'Season avg', '13 h', '>192<', '1h 45m']);
    expect(table('season')).toContain('MVP of the day 2 times');
  });

  it('draws the day', () => {
    const day: LbToday = {
      date: '2026-12-28',
      rows: [{ name: 'Sam', level: 8, me: true, minutes: 147, games: 19, points: 280, mvps: 1 }, { name: 'Kes', level: 5, me: false, minutes: 0, games: 0, points: 0, mvps: 0 }],
      last: { date: '2026-12-27', name: 'Kes', me: false, minutes: 60, games: 1, points: 67, final: true },
      won: [], total: 1,
    };
    const html = renderToStaticMarkup(createElement(DayView, { day, onOpen: () => undefined }));
    for (const t of ['Best day so far', `MVP of ${formatDate('2026-12-27')}`, '280', '2h 27m', '19 ranked games', '1 ranked game<', 'been the MVP 1 time.']) expect(html).toContain(t);
    expect(html).not.toMatch(/NaN|undefined|Infinity|Decided at/);
    const empty = renderToStaticMarkup(createElement(DayView, { day: { date: '2026-12-27', rows: [], won: [], total: 0 }, onOpen: () => undefined }));
    expect(empty).toContain('Be the first!');
    expect(empty).toContain('first MVP is decided after today');
    expect(empty).not.toMatch(/NaN|Infinity/);
  });
});

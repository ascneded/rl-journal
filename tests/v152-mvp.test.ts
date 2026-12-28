// 1.52: the MVP of a day is decided once everyone on the leaderboard has ended that day.
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { cleanOpen, today } from '../server/worker';
import type { LbSummary, LbToday } from '../src/shared/leaderboard';
import { createDefaultData, endDay, setDayEnd } from '../src/renderer/lib/journal';
import { leaderboardSummary, openDay } from '../src/renderer/lib/leaderboard';
import { DayView, waitingText } from '../src/renderer/components/DayBoard';
import { online, pc, type Online } from './leaderboardOnline';

vi.hoisted(() => {
  (globalThis as any).window ??= { addEventListener: () => undefined };
});

const at = (s: string) => Date.parse(s);
interface P {
  days?: Record<string, number>;
  /** The day they're on; missing = an app from before 1.52. */
  open?: string;
  ends?: string;
  seen?: string;
}
function player(o: Online, id: string, { days = {}, open, ends, seen = '2026-12-28T20:00:00.000Z' }: P) {
  o.db.prepare('INSERT INTO players (id, name, name_key, joined_at, updated_at) VALUES (?1, ?1, ?1, ?2, ?3) ON CONFLICT (id) DO UPDATE SET updated_at = excluded.updated_at').run(id, '2026-12-01', seen);
  for (const [date, minutes] of Object.entries(days)) o.db.prepare('INSERT OR REPLACE INTO days VALUES (?, ?, ?, 0, 0, 0)').run(id, date, minutes);
  if (open) o.db.prepare('INSERT OR REPLACE INTO open_days VALUES (?, ?, ?)').run(id, open, ends ? at(ends) : null);
}
const D = '2026-12-28';
const NEXT = '2026-12-29';
/** What `id` sees about the MVP of the 28th. */
const last = async (o: Online, now: string, id = 'ann') => {
  const t = await today(id, { date: NEXT }, o.env, at(now));
  return t.last && { name: t.last.name, final: t.last.final, waiting: t.last.waiting?.map((w) => w.name).sort() };
};

describe('the MVP waits for everyone', () => {
  it('is decided the moment the last one ends the day, also before midnight', async () => {
    const o = online();
    player(o, 'ann', { days: { [D]: 100 }, open: NEXT });
    player(o, 'bob', { days: { [D]: 90 }, open: D });
    expect(await last(o, '2026-12-28T21:00:00Z')).toEqual({ name: 'ann', final: false, waiting: ['bob'] });
    // Still training after midnight, for the day that's still open.
    player(o, 'bob', { days: { [D]: 150 }, open: D });
    expect(await last(o, '2026-12-29T02:00:00Z')).toEqual({ name: 'bob', final: false, waiting: ['bob'] });
    player(o, 'bob', { open: NEXT });
    expect(await last(o, '2026-12-29T02:10:00Z')).toEqual({ name: 'bob', final: true, waiting: undefined });
  });

  it('also past noon, as long as somebody who played has not ended the day', async () => {
    const o = online();
    player(o, 'ann', { days: { [D]: 100 }, open: NEXT });
    player(o, 'bob', { days: { [D]: 90 }, open: D });
    expect(await last(o, '2026-12-29T18:00:00Z')).toMatchObject({ final: false, waiting: ['bob'] });
    // Forgotten: two days later it's decided without them.
    expect(await last(o, '2026-12-30T11:59:00Z')).toMatchObject({ final: false });
    expect(await last(o, '2026-12-30T12:00:00Z')).toMatchObject({ name: 'ann', final: true });
  });

  it('waits for somebody who may still come online that day, but not for who has been away', async () => {
    const o = online();
    player(o, 'ann', { days: { [D]: 100 }, open: NEXT });
    player(o, 'gone', { open: '2026-12-10', seen: '2026-12-10T10:00:00.000Z' });
    player(o, 'late', { open: D, seen: '2026-12-27T10:00:00.000Z' });
    expect(await last(o, '2026-12-28T21:00:00Z')).toMatchObject({ final: false, waiting: ['late'] });
    // Nothing done by noon the day after: the day is over everywhere.
    expect(await last(o, '2026-12-29T11:59:00Z')).toMatchObject({ final: false });
    expect(await last(o, '2026-12-29T12:00:00Z')).toMatchObject({ name: 'ann', final: true });
  });

  it('knows when a day ends by itself, also with the app closed', async () => {
    const o = online();
    player(o, 'ann', { days: { [D]: 100 }, open: NEXT });
    player(o, 'six', { days: { [D]: 20 }, open: D, ends: '2026-12-29T04:00:00Z' });
    // Last seen a day earlier: that day's end plus a day.
    player(o, 'midnight', { open: '2026-12-27', ends: '2026-12-27T22:00:00Z' });
    expect(await last(o, '2026-12-28T21:59:00Z')).toMatchObject({ waiting: ['midnight', 'six'] });
    expect(await last(o, '2026-12-29T03:59:00Z')).toMatchObject({ waiting: ['six'] });
    expect(await last(o, '2026-12-29T04:00:00Z')).toMatchObject({ name: 'ann', final: true });
  });

  it('decides like before with apps that do not tell their day, and does not wait for hidden players', async () => {
    const o = online();
    player(o, 'ann', { days: { [D]: 100 }, open: NEXT });
    player(o, 'old', { days: { [D]: 90 } });
    player(o, 'cheat', { days: { [D]: 900 }, open: D });
    o.db.exec("UPDATE players SET hidden = 1 WHERE id = 'cheat'");
    expect(await last(o, '2026-12-29T11:00:00Z')).toMatchObject({ final: false, waiting: ['old'] });
    expect(await last(o, '2026-12-29T12:00:00Z')).toMatchObject({ name: 'ann', final: true });
  });

  it('never decides a day before the one before it', async () => {
    const o = online();
    player(o, 'ann', { days: { '2026-12-27': 10, [D]: 100 }, open: NEXT });
    player(o, 'bob', { days: { '2026-12-27': 50 }, open: '2026-12-27' });
    await last(o, '2026-12-28T23:00:00Z');
    expect(o.db.prepare('SELECT date FROM mvps').all()).toEqual([]);
    player(o, 'bob', { open: NEXT });
    await last(o, '2026-12-28T23:30:00Z');
    expect(o.db.prepare('SELECT date, player_id AS id FROM mvps ORDER BY date').all().map((r: any) => `${r.date} ${r.id}`)).toEqual(['2026-12-27 bob', '2026-12-28 ann']);
  });
});

describe('from the app', () => {
  it('sends the day you are on, again only when it changes, and ending it decides the MVP', async () => {
    const o = online();
    const [me, sam] = [pc(o), pc(o, '100002')];
    const day = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const s = (minutes: number, open: string): LbSummary => ({ level: 3, days: [{ date: day, minutes, games: 0, wins: 0, losses: 0 }], open: { date: open } });
    await me.lb.join('Me');
    await sam.lb.join('Sam');
    await me.lb.update(s(50, day));
    await sam.lb.update(s(30, day));
    const sends = () => me.s.calls.filter((c) => c === '/send').length;
    const before = sends();
    await me.lb.update(s(50, day));
    expect(sends()).toBe(before);
    await me.lb.update(s(50, tomorrow));
    expect(sends()).toBe(before + 1);
    expect(((await me.lb.today(tomorrow)) as LbToday).last).toMatchObject({ name: 'Me', final: false, waiting: [{ name: 'Sam', me: false }] });
    // The last one's scores arrive together with the end of their day.
    await sam.lb.update(s(80, tomorrow));
    expect(o.db.prepare('SELECT player_id AS id, minutes FROM mvps').all().map((r: any) => ({ ...r }))).toEqual([{ id: '100002', minutes: 80 }]);
    await sam.lb.leave();
    expect(o.db.prepare('SELECT player_id AS id FROM open_days').all().map((r: any) => r.id)).toEqual(['100001']);
  });

  it('tells when the day ends, for each way days can end', () => {
    const data = createDefaultData();
    data.settings.openDay = D;
    setDayEnd(data, 'button', undefined, new Date(2026, 11, 28, 20));
    expect(openDay(data.settings, D)).toEqual({ date: D });
    setDayEnd(data, 'time', '06:00', new Date(2026, 11, 28, 20));
    expect(openDay(data.settings, D)).toEqual({ date: D, ends: new Date(2026, 11, 29, 6).getTime() });
    data.settings.keptDay = D; // reopened after its time
    expect(openDay(data.settings, D).ends).toBe(new Date(2026, 11, 30, 6).getTime());
    setDayEnd(data, 'midnight', undefined, new Date(2026, 11, 28, 20));
    expect(openDay(data.settings, D)).toEqual({ date: D, ends: new Date(2026, 11, 29).getTime() });
    const mine = createDefaultData();
    mine.settings.openDay = D;
    endDay(mine, D);
    expect(leaderboardSummary(mine, mine.settings.openDay!).open).toEqual({ date: NEXT });
  });

  it('takes only days that make sense', () => {
    const now = at('2026-12-28T12:00:00Z');
    expect(cleanOpen({ date: NEXT }, now)).toEqual({ date: NEXT, ends: null });
    expect(cleanOpen({ date: D, ends: at('2026-12-29T04:00:00Z') }, now)).toEqual({ date: D, ends: at('2026-12-29T04:00:00Z') });
    expect(cleanOpen({ date: D, ends: 5 }, now)).toEqual({ date: D, ends: null });
    for (const bad of [undefined, {}, { date: '2027-05-01' }, { date: 'x' }, { date: 5 }]) expect(cleanOpen(bad, now)).toBeNull();
  });

  it('says who it is waiting for', () => {
    const w = (...names: string[]) => names.map((name) => ({ name, me: name === 'me' }));
    expect(waitingText(w('me'))).toBe('Not final yet: waiting for you to end the day');
    expect(waitingText(w('me', 'Sam', 'Kes'))).toBe('Not final yet: waiting for you, Sam and Kes to end the day');
    expect(waitingText(w('a', 'b', 'c', 'd', 'e'))).toBe('Not final yet: waiting for a, b, c and 2 others to end the day');
    expect(waitingText([])).toBe('Not final yet');
    const day: LbToday = { date: NEXT, rows: [], won: [], total: 0, last: { date: D, name: 'Kes', me: false, minutes: 60, games: 1, points: 67, final: false, waiting: w('Sam') } };
    const html = renderToStaticMarkup(createElement(DayView, { day, onOpen: () => undefined }));
    expect(html).toContain('waiting for Sam to end the day');
    expect(html).toContain('once everyone has ended their day');
  });
});

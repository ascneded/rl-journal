// 1.60: the ranked title a player shows stands under their name on the leaderboard.
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

vi.hoisted(() => {
  (globalThis as any).window ??= { addEventListener: () => undefined };
});

import { today as dayBoard, week } from '../server/worker';
import { leaderboardProfile } from '../src/renderer/lib/leaderboard';
import { createDefaultData, createSeason, normalizeData } from '../src/renderer/lib/journal';
import { LeaderboardTable, TitlePicker } from '../src/renderer/pages/LeaderboardPage';
import { useStore } from '../src/renderer/store';
import type { LbRow, LbSummary } from '../src/shared/leaderboard';
import { online, pc, rows } from './leaderboardOnline';

const today = new Date().toISOString().slice(0, 10);
const title = { level: 7, season: 25 };
const summary = (name: string, t?: typeof title): LbSummary => ({ level: 7, name, profile: { title: { level: 9, season: 25 }, ...(t ? { boardTitle: t } : {}), activities: [] }, days: [{ date: today, minutes: 60, games: 1, wins: 1, losses: 0 }] });

describe('titles on the server', () => {
  it('go with every board, follow a change, and disappear with a hidden profile', async () => {
    const o = online();
    const sam = pc(o, '100001');
    const me = pc(o, '100002');
    await sam.lb.join('Sam');
    await sam.lb.update(summary('Sam', title));
    await me.lb.join('Me');
    await me.lb.update(summary('Me'));
    const all = async () => [await rows(me.lb), (await dayBoard('100002', { date: today }, o.env)).rows, (await week('100002', { date: today }, o.env)).rows].map((list) => [list.find((r) => r.name === 'Sam')!.title, 'title' in list.find((r) => r.name === 'Me')!]);
    expect(await all()).toEqual(Array(3).fill([title, false]));
    await sam.lb.update(summary('Sam', { level: 10, season: 25 }));
    expect((await all())[0][0]).toEqual({ level: 10, season: 25 });
    // Chosen not to show one: gone from the board, still on the profile.
    await sam.lb.update(summary('Sam'));
    expect(await all()).toEqual(Array(3).fill([undefined, false]));
    expect(await me.lb.player('Sam')).toMatchObject({ title: { level: 9 } });
    await sam.lb.update(summary('Sam', title));
    expect((await all())[0][0]).toEqual(title);
    await sam.lb.setShare(false);
    expect(await all()).toEqual(Array(3).fill([undefined, false]));
  });
});

describe('titles on the page', () => {
  const row = (name: string, x: Partial<LbRow> = {}): LbRow => ({ name, level: 8, hours: 13, games: 192, wins: 0, losses: 0, me: false, weekMinutes: 105, weekGames: 27, seasonMinutes: 42, seasonGames: 10, ...x });
  const set = (shown: string | undefined, share: boolean) => {
    const data = createDefaultData();
    createSeason(data, 25, '2026-12-09', 60);
    data.profile = { name: 'Ascènd!', title: 'tester:8' }; // the Profile's own title never shows here by itself
    if (shown) data.settings.boardTitle = shown;
    const s = { data, leaderboard: { state: 'joined' as const, name: 'Ascènd!', share } };
    useStore.setState(s);
    Object.assign(useStore.getInitialState(), s);
  };
  const table = () => renderToStaticMarkup(createElement(LeaderboardTable, { rows: [row('Ascènd!', { me: true }), row('Sam', { title }), row('Kes')], sort: 'training', scope: 'season', onOpen: () => undefined }));

  it('stand under the names; your own follows your journal at once', () => {
    set('tester:10', true);
    const html = table();
    expect(html).toContain('SEASON 25 WARRIOR');
    expect(html).toContain('SEASON 25 KAMI!');
    expect(html.split('class="lb-title"').length - 1).toBe(2);
    set('tester:10', false); // hidden: nobody else sees it, so you don't either
    expect(table()).not.toContain('KAMI!');
  });

  it('is off until you choose one, also with a title on your Profile', () => {
    set(undefined, true);
    expect(table()).not.toContain('POSSESSED');
    expect(renderToStaticMarkup(createElement(TitlePicker))).toMatch(/value="" selected/);
    const data = useStore.getState().data;
    expect(leaderboardProfile(data, today)).toMatchObject({ title: { level: 8 } });
    expect(leaderboardProfile(data, today)).not.toHaveProperty('boardTitle');
    data.settings.boardTitle = 'tester:10';
    expect(leaderboardProfile(data, today)).toMatchObject({ title: { level: 8 }, boardTitle: { level: 10 } });
    expect(normalizeData(structuredClone(data)).settings.boardTitle).toBe('tester:10');
  });

  it('can be picked on the leaderboard', () => {
    set('tester:9', true);
    const html = renderToStaticMarkup(createElement(TitlePicker));
    expect(html).toContain('t show a title');
    expect(html.split('<option').length - 1).toBe(5);
    expect(html).toMatch(/value="tester:9" selected/);
    useStore.setState({ data: createDefaultData() });
    Object.assign(useStore.getInitialState(), { data: createDefaultData() });
    expect(renderToStaticMarkup(createElement(TitlePicker))).toBe('');
  });
});

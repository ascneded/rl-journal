// 1.55: the check itself, from the first start after the update.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppData, AppNotification } from '../src/shared/model';
import type { GamesCheck, GamesLookup, LogGame } from '../src/shared/games';

const rlj = vi.hoisted(() => {
  const calls = { saved: [] as string[], done: [] as [string, string][] };
  const api = {
    calls,
    check: { found: true, games: [], open: [] } as any,
    look: { full: [], saved: [], hints: [] } as any,
    gamesCheck: async () => structuredClone(api.check),
    gamesLookup: async () => api.look,
    gameDone: (k: string, o: string) => void calls.done.push([k, o]),
    gamesLog: () => undefined,
    saveData: async (d: unknown) => (calls.saved.push(JSON.stringify(d)), true),
  };
  (globalThis as any).window ??= { addEventListener: () => undefined };
  (globalThis as any).window.rlj = api;
  return api;
});
import { checkGames, startGamesCheck } from '../src/renderer/gamesRuntime';
import { addToDay, createDefaultData, createSeason, normalizeData } from '../src/renderer/lib/journal';
import { useStore } from '../src/renderer/store';

const ME = 'Epic|me|0';
const DAY = 86_400_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const localDay = (iso: string) => new Date(Date.parse(iso) - new Date(iso).getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const guid = (n: number) => String(n).padStart(32, 'B');
/** Played at noon, so the day is never in doubt. */
const noon = (daysAgo: number, minutes = 0) => {
  const d = new Date(Date.now() - daysAgo * DAY);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, minutes).toISOString();
};
const game = (n: number, end: string, over: Partial<LogGame> = {}): LogGame => ({ guid: guid(n), playlistId: 11, startedAt: new Date(Date.parse(end) - 360_000).toISOString(), endedAt: end, player: ME, seconds: 300, points: 100, ...over });
const said: AppNotification[] = [];
const data = () => useStore.getState().data;
const set = (check: Partial<GamesCheck>, look: Partial<GamesLookup> = {}) => {
  rlj.check = { found: true, games: [], open: [], ...check };
  rlj.look = { full: [], saved: [], hints: [], ...look };
};

beforeEach(() => {
  vi.useRealTimers();
  const d: AppData = normalizeData(createDefaultData());
  createSeason(d, 25, localDay(noon(6)));
  d.accounts.push({ id: 'a', label: 'Main', platform: 'epic', inGameNames: ['Me'], primaryIds: [ME], liveGame: true, color: '#fff', createdAt: ago(9 * DAY) });
  useStore.setState({ data: d, games: null });
  said.length = 0;
  rlj.calls.saved.length = 0;
  rlj.calls.done.length = 0;
  vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval'] });
  startGamesCheck((n) => n && said.push(n));
});

describe('the first start after the update', () => {
  it('adds every game that was not logged to the day it was played on', async () => {
    set({ games: [game(1, noon(5)), game(2, noon(5, 10)), game(3, noon(2), { endedAt: undefined, leftAt: noon(2) }), game(4, noon(2, 30))] }, { hints: [{ at: noon(5), result: 'win', mine: 3, theirs: 1 }, { at: noon(2, 30), scores: [2, 5] }] });
    const report = await checkGames();
    expect(report).toMatchObject({ total: 4, logged: 4, missing: [] });
    expect(data().matches.map((m) => [m.guid, m.date, m.result])).toEqual([
      [guid(1), localDay(noon(5)), 'win'],
      [guid(2), localDay(noon(5)), 'unknown'],
      [guid(3), localDay(noon(2)), 'loss'],
      [guid(4), localDay(noon(2)), 'unknown'],
    ]);
    const day = (n: number) => data().seasons[0].days.find((d) => d.date === localDay(noon(n)))!;
    expect(day(5).entries).toMatchObject([{ amount: 2, wins: 1, losses: 0 }]);
    expect(day(2).entries).toMatchObject([{ amount: 2, wins: 0, losses: 1 }]);
    expect(said).toHaveLength(1);
    expect(said[0].title).toBe("4 games that weren't in your journal were added");
    expect(said[0].body).toContain('who won the 2 without a result');
    // It's on disk, and nothing is added or said twice.
    expect(JSON.parse(rlj.calls.saved.at(-1)!).matches).toHaveLength(4);
    await checkGames();
    expect(data().matches).toHaveLength(4);
    expect(said).toHaveLength(1);
  });

  it('only asks about games that were maybe added by hand', async () => {
    addToDay(data().seasons[0].days.find((d) => d.date === localDay(noon(2)))!, { activityId: 'act-2s', measure: 'amount', amount: 1, wins: 1, losses: 0 });
    set({ games: [game(1, noon(5)), game(2, noon(2))] });
    const report = await checkGames();
    expect(data().matches.map((m) => m.guid)).toEqual([guid(1)]);
    expect(report!.missing).toMatchObject([{ guid: guid(2), doubt: 'hand', hand: 1 }]);
    expect(said.map((n) => n.title)).toEqual(["1 game that wasn't in your journal was added", "1 game you played isn't in your journal"]);
    await checkGames();
    expect(said).toHaveLength(2);
  });

  it('does not bring back a game that is deleted after that', async () => {
    set({ games: [game(1, noon(5))] });
    await checkGames();
    useStore.getState().mutate((d) => {
      d.matches = [];
      d.seasons[0].days.forEach((x) => (x.entries = []));
    });
    expect((await checkGames())!.missing).toEqual([]);
    expect(data().matches).toEqual([]);
    expect(data().removedGames).toHaveLength(1);
  });

  it('confirms games from the last run only when they are saved', async () => {
    const live: any = { guid: guid(7), endedAt: noon(1), playlistId: 11, winnerTeamNum: 0, leftEarly: false, overtime: false, teams: [{ teamNum: 0, score: 2 }, { teamNum: 1, score: 1 }], players: [], localPlayer: { name: 'Me', primaryId: ME, teamNum: 0 } };
    set({ open: [live] });
    const save = rlj.saveData;
    rlj.saveData = async () => false;
    await checkGames();
    expect(rlj.calls.done).toEqual([]);
    rlj.saveData = save;
    await checkGames();
    expect(rlj.calls.done).toEqual([[`${guid(7)}|11`, 'known']]);
    expect(data().matches).toHaveLength(1);
  });
});

it('after restoring a backup, older games are offered instead of added', async () => {
  useStore.getState().replaceData(data());
  set({ games: [game(1, noon(5))] });
  expect((await checkGames())!.missing).toHaveLength(1);
  expect(data().matches).toEqual([]);
});

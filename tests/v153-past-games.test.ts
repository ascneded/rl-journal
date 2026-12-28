// 1.53: games with friends from before the app saved who was in them: both journals have the same game.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AppData, Friend, MatchRecord } from '../src/shared/model';
import type { LbGame, LbSharedGame, LbSummary } from '../src/shared/leaderboard';
import { cleanGames } from '../server/worker';
import { createDefaultData, normalizeData } from '../src/renderer/lib/journal';
import { friendRecord, gamesTogether, matchesWithoutFriend, playedText } from '../src/renderer/lib/friends';
import { applyShared, gamesToSend, sameTeam, soloGame } from '../src/renderer/lib/met';
import { isDuel, together } from '../src/renderer/lib/together';
import { online, pc, type Online } from './leaderboardOnline';

vi.hoisted(() => {
  (globalThis as any).window ??= { addEventListener: () => undefined };
});
import { FriendStats } from '../src/renderer/components/FriendStats';
import { useStore } from '../src/renderer/store';
import { findSharedGames } from '../src/renderer/lib/recognize';

const me = (primaryId: string, goals = 0, assists = 0) => ({ name: 'x', primaryId, teamNum: 0, score: 0, goals, assists, saves: 0, shots: 0, demos: 0 });
let n = 0;
function game(data: AppData, guid: string | undefined, x: Partial<MatchRecord> & { score?: [number, number]; id?: string } = {}): MatchRecord {
  n++;
  const { score = [3, 1], ...rest } = x;
  const m: MatchRecord = {
    id: `m${n}`, guid, at: new Date(Date.UTC(2026, 11, 1, 10, n)).toISOString(), date: '2026-12-01', seasonId: 's', dayId: 'd', entryId: 'e', activityId: 'a',
    playlistId: 11, mode: 'Ranked 2s', accountId: 'acc1', result: score[0] > score[1] ? 'win' : 'loss', teamScore: score[0], opponentScore: score[1], me: me('Epic|me|0'), source: 'game', ...rest,
  };
  data.matches.push(m);
  return m;
}
const account = (id: string, label: string, pid: string): any => ({ id, label, platform: 'epic', inGameNames: [], primaryIds: [pid], liveGame: true, color: '#123456', createdAt: '' });
const friend = (playerId = 'tag-sam'): Friend => ({ id: 'f1', name: 'Sam', playerId, primaryIds: [], createdAt: '2026-12-27' });
const run = (d: AppData, shared: LbSharedGame[]) => applyShared(d, shared, (fn) => fn(d));
let data: AppData;
beforeEach(() => {
  n = 0;
  data = createDefaultData();
  data.accounts = [account('acc1', 'Main', 'Epic|me|0'), account('acc2', 'Smurf', 'Steam|me2|0')];
  data.friends = [friend()];
});

describe('the same team or not', () => {
  it('comes from the team in both journals', () => {
    for (const playlistId of [11, 6]) {
      expect(sameTeam({ playlistId }, 0, 0)).toBe(true);
      expect(sameTeam({ playlistId }, 0, 1)).toBe(false);
    }
  });
  it('is a good guess for the few games without one', () => {
    expect(sameTeam({ playlistId: 11 }, undefined, 1)).toBe(true);
    for (const playlistId of [10, 53, 6]) expect(sameTeam({ playlistId }, 0, undefined)).toBe(false);
  });
});

describe('what is sent', () => {
  it('is every game with an id, without practice, notes or names', () => {
    game(data, 'g1', { note: 'SECRET', accountId: 'acc2', me: me('Steam|me2|0') });
    game(data, 'g2', { leftEarly: true, result: 'loss', score: [0, 2] });
    game(data, undefined);
    game(data, 'g3', { playlistId: 9 });
    game(data, 'g4', { me: undefined, teamScore: undefined, opponentScore: undefined });
    expect(gamesToSend(data)).toEqual([
      { guid: 'g1', account: 'Steam|me2|0', team: 0, solo: false },
      { guid: 'g2', account: 'Epic|me|0', team: 0, solo: true },
      { guid: 'g4', account: 'Epic|me|0', solo: true },
    ]);
  });
  it('knows a private match with teammates', () => {
    const p = { playlistId: 6, mode: 'Private Match' };
    expect(soloGame(game(data, 'a', { ...p, me: me('x', 3) }))).toBe(true);
    expect(soloGame(game(data, 'b', { ...p, me: me('x', 2) }))).toBe(true); // an own goal
    expect(soloGame(game(data, 'c', { ...p, me: me('x', 1) }))).toBe(false);
    expect(soloGame(game(data, 'd', { ...p, me: me('x', 3, 1) }))).toBe(false);
    expect(soloGame(game(data, 'e', { ...p, me: me('x', 0), opponents: [{ name: 'a' }] }))).toBe(true);
    expect(soloGame(game(data, 'f', { ...p, me: me('x', 3), opponents: [{ name: 'a' }, { name: 'b' }] }))).toBe(false);
    expect(soloGame(game(data, 'g', { ...p, me: me('x', 3), others: [{ name: 'a', mate: true }] }))).toBe(false);
  });
});

describe('in the journal', () => {
  const [WITH, VS] = [0, 1] as const;
  const shared = (guid: string, team: 0 | 1, x: Partial<LbSharedGame> = {}): LbSharedGame => ({ guid, id: 'tag-sam', account: '#abc', team, solo: true, ...x });

  it('old games count as games together, by kind and account', () => {
    game(data, 'r1');
    game(data, 'r2', { score: [0, 2], accountId: 'acc2' });
    game(data, 'c1', { playlistId: 10, mode: 'Ranked 1s' });
    game(data, 'p1', { playlistId: 6, mode: 'Private Match', me: me('x', 3) });
    game(data, 'p2', { playlistId: 6, mode: 'Private Match', score: [2, 5], me: me('x', 2) });
    game(data, 'p3', { playlistId: 6, mode: 'Private Match', me: me('x', 1) });
    game(data, 'alone');
    expect(friendRecord(data, data.friends![0]).all).toHaveLength(0);
    const list = [shared('r1', WITH), shared('r2', WITH, { account: '#def' }), shared('c1', VS), shared('p1', VS), shared('p2', VS), shared('p3', VS), shared('elsewhere', WITH), shared('alone', WITH, { id: 'tag-other' })];
    expect(run(data, list)).toEqual([{ name: 'Sam', games: 6 }]);
    const f = data.friends![0];
    const t = together(data, f);
    expect(t.all).toEqual({ ranked: { games: 3, wins: 2, losses: 1 }, casual: { games: 0, wins: 0, losses: 0 }, private: { games: 3, wins: 2, losses: 1 } });
    expect(t.mates).toEqual({ games: 2, wins: 1, losses: 1 });
    expect(t.against).toEqual({ games: 1, wins: 1, losses: 0 });
    // p3 was a 2v2 or bigger: your team scored two more than you.
    expect(t.duels).toMatchObject({ games: 2, wins: 1, losses: 1 });
    expect(isDuel(data.matches[5], 'f1')).toBe(false);
    expect(t.accounts.map((a) => [a.unseen, a.games])).toEqual([[1, 5], [2, 1]]);
    expect(friendRecord(data, f)).toMatchObject({ wins: 2, losses: 1 });
    expect(matchesWithoutFriend(data)).toHaveLength(0);
    expect(playedText(data, data.matches[0])).toBe('with Sam');
    expect(playedText(data, data.matches[2])).toBe('vs Sam');
    expect(playedText(data, data.matches[6])).toBe('');
    // Again: nothing changes, so nothing is saved or told.
    expect(run(data, list)).toBeNull();
    expect(JSON.parse(JSON.stringify(normalizeData(structuredClone(data)).matches))).toEqual(JSON.parse(JSON.stringify(data.matches)));
  });

  it('an account gets its name once you have seen it, and what a game itself says goes first', () => {
    game(data, 'old');
    run(data, [shared('old', WITH)]);
    game(data, 'new', { others: [{ name: 'SamMain', primaryId: 'Epic|sam|0', mate: true }] });
    expect(run(data, [shared('old', WITH, { account: 'Epic|sam|0' }), shared('new', WITH, { account: 'Epic|sam|0' })])).toEqual([{ name: 'Sam', games: 1 }]);
    expect(together(data, data.friends![0]).accounts).toMatchObject([{ name: 'SamMain', platform: 'epic', games: 2 }]);
    data.friends![0].primaryIds = ['Epic|sam|0'];
    delete data.matches[1].met;
    expect(run(data, [shared('new', VS)])).toBeNull();
    expect(gamesTogether(data, ['Epic|sam|0'], 'f1').map((g) => g.mate)).toEqual([true, true]);
  });

  it('keeps who you chose for a private match', () => {
    data.friends!.push({ ...friend('tag-kes'), id: 'f2', name: 'Kes' });
    const p = { playlistId: 6, mode: 'Private Match' };
    game(data, 'p1', { ...p, friendIds: [] });
    game(data, 'p2', p);
    run(data, [shared('p1', VS), shared('p2', VS), shared('p2', VS, { id: 'tag-kes' })]);
    expect(data.matches.map((m) => m.friendIds)).toEqual([[], ['f1', 'f2']]);
    expect(isDuel(data.matches[1], 'f1')).toBe(false);
  });

  it('shows on their profile', () => {
    game(data, 'r1');
    (useStore.getInitialState() as any).data = data;
    const html = () => renderToStaticMarkup(createElement(FriendStats, { friend: data.friends![0] })).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    expect(html()).toContain('version 1.53 or newer');
    run(data, [shared('r1', WITH)]);
    expect(html()).toContain('1 – 0 As teammates');
  });
});

describe('through the leaderboard', () => {
  const summary = (accounts: string[] = []): LbSummary => ({ level: 3, days: [], profile: { activities: [], accounts } });
  const g = (guid: string, x: Partial<LbGame> = {}): LbGame => ({ guid, account: 'Epic|me|0', team: 0, solo: false, ...x });
  async function two(o: Online) {
    const [a, b] = [pc(o), pc(o, '100002')];
    await a.lb.join('Me');
    await b.lb.join('Sam');
    await a.lb.update(summary(['Epic|me|0']));
    await b.lb.update(summary(['Epic|sam|0']));
    return { a, b, tag: (await a.lb.player('Sam') as any).tag as string };
  }

  it('finds only the games in both journals', async () => {
    const o = online();
    const { a, b, tag } = await two(o);
    expect(await a.lb.games([g('G-1'), g('G-2')], [])).toEqual([]);
    const seen = await b.lb.games([g('g-1', { account: 'Epic|sam|0', team: 1 }), g('g-3', { account: 'Epic|sam|0' })], ['Epic|me|0']);
    expect(seen).toMatchObject([{ guid: 'g-1', account: 'Epic|me|0', team: 0 }]);
    const mine = await a.lb.games([g('G-1'), g('G-2')], []);
    expect(mine).toEqual([{ guid: 'G-1', id: tag, account: expect.stringMatching(/^#[\w-]{22}$/), team: 1, solo: false }]);
    // Nothing readable is kept, and a game you didn't log yourself tells you nothing.
    const kept = JSON.stringify(o.db.prepare('SELECT * FROM games').all());
    expect(kept).not.toMatch(/g-\d|epic|sam/i);
    const third = pc(o, '100003');
    await third.lb.join('Eve');
    await third.lb.update(summary());
    const game1 = o.db.prepare('SELECT game FROM games GROUP BY game HAVING COUNT(*) = 2').get() as any;
    expect(await (third.lb as any).ask('/shared-games', { games: [game1.game] })).toEqual({ games: [] });
  });

  it('sends a game once, again when it changed, and takes deleted ones away', async () => {
    const o = online();
    const { a } = await two(o);
    const sends = () => a.s.calls.filter((c) => c === '/games').length;
    await a.lb.games([g('1'), g('2')], []);
    await a.lb.games([g('1'), g('2')], []);
    expect(sends()).toBe(1);
    await a.lb.games([g('1', { team: 1 })], []);
    expect(sends()).toBe(2);
    expect(o.db.prepare('SELECT team FROM games').all().map((r: any) => r.team)).toEqual([1]);
    // A new PC with an empty journal takes nothing away.
    await a.lb.games([], []);
    expect(o.db.prepare('SELECT COUNT(*) AS n FROM games').get()).toMatchObject({ n: 1 });
  });

  it('handles thousands of games', async () => {
    const o = online();
    const { a, b } = await two(o);
    const list = Array.from({ length: 1201 }, (_, i) => g(`x${i}`));
    await a.lb.games(list, []);
    expect(o.db.prepare('SELECT COUNT(*) AS n FROM games').get()).toMatchObject({ n: 1201 });
    expect(await b.lb.games(list, [])).toHaveLength(1201);
  });

  it('stops with the profile: hidden, left, or never shown', async () => {
    const o = online();
    const { a, b } = await two(o);
    const count = (id: string) => (o.db.prepare('SELECT COUNT(*) AS n FROM games WHERE player_id = ?').get(id) as any).n;
    await a.lb.games([g('1')], []);
    await b.lb.games([g('1')], []);
    await b.lb.setShare(false);
    expect(count('100002')).toBe(0);
    expect(await a.lb.games([g('1')], [])).toEqual([]);
    const calls = b.s.calls.length;
    expect(await b.lb.games([g('1')], [])).toBeNull();
    expect(b.s.calls.slice(calls)).not.toContain('/games');
    await expect((b.lb as any).ask('/games', { games: [['a'.repeat(22), null, 1, 0]] })).rejects.toThrow('NOT_SHARED');
    // Shown again: everything goes out again.
    await b.lb.setShare(true);
    await b.lb.games([g('1')], []);
    expect(count('100002')).toBe(1);
    o.db.exec("UPDATE players SET hidden = 1 WHERE id = '100002'");
    expect(await a.lb.games([g('1')], [])).toEqual([]);
    await b.lb.leave();
    expect(count('100002')).toBe(0);
  });

  it('waits with games when there is no internet or the leaderboard is older', async () => {
    const o = online();
    const { a } = await two(o);
    a.s.online = false;
    expect(await a.lb.games([g('1')], [])).toBeNull();
    a.s.online = true;
    await a.lb.games([g('1')], []);
    expect(o.db.prepare('SELECT COUNT(*) AS n FROM games').get()).toMatchObject({ n: 1 });
  });

  it('keeps only what makes sense', () => {
    const id = 'a'.repeat(22);
    expect(cleanGames([[id, 'nope', 2, 'yes'], ['short', null, 1, 1], 5, null])).toEqual([[id, null, null, 1]]);
    expect(cleanGames('x')).toEqual([]);
  });

  it('from start to end in the app, with one message', async () => {
    const o = online();
    const { a, b, tag } = await two(o);
    data.friends = [friend(tag)];
    for (let i = 0; i < 3; i++) game(data, `g${i}`);
    await b.lb.games([g('g0', { account: 'Epic|sam|0' }), g('g1', { team: 1 }), g('zzz')], []);
    (window as any).rlj = { saveData: async () => undefined, leaderboardGames: (list: LbGame[], seen: string[]) => a.lb.games(list, seen) };
    useStore.setState({ data, leaderboard: { state: 'joined', share: true } });
    expect(await findSharedGames()).toMatchObject({ title: 'Found 2 games with Sam', page: 'friends' });
    const now = useStore.getState().data;
    expect(gamesTogether(now, [], 'f1').map((x) => x.mate)).toEqual([false, true]);
    expect(await findSharedGames()).toBeUndefined();
    expect(useStore.getState().data).toBe(now);
    useStore.setState({ leaderboard: { state: 'joined', share: false } });
    expect(await findSharedGames()).toBeUndefined();
  });
});

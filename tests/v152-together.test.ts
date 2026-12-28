// 1.52: your own numbers with a friend, on their profile.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AppData, Friend, MatchRecord } from '../src/shared/model';
import type { LbPlayer } from '../src/shared/leaderboard';
import { createDefaultData } from '../src/renderer/lib/journal';
import { gameKind, isDuel, together } from '../src/renderer/lib/together';

vi.hoisted(() => {
  (globalThis as any).window ??= { addEventListener: () => undefined };
});
import { PlayerProfile } from '../src/renderer/pages/PlayerPage';
import { useStore } from '../src/renderer/store';

const [MAIN, ALT] = ['Epic|sam-main|0', 'Steam|765|0'];
const sam: Friend = { id: 'f1', name: 'Sam', playerId: 'tag-sam', primaryIds: [MAIN, ALT], createdAt: '2026-12-01' };
let n = 0;
type G = Partial<MatchRecord> & { with?: string; vs?: string; score?: [number, number] };
/** A game: `with` / `vs` = Sam's account on your team / the other one. Later ones are newer. */
function game(data: AppData, { with: mate, vs, score = [3, 1], ...x }: G) {
  n++;
  const id = mate ?? vs;
  const player = id ? { name: id === MAIN ? 'SamMain' : 'SamAlt', primaryId: id } : undefined;
  const won = score[0] > score[1];
  const isPrivate = x.playlistId === 6;
  data.matches.push({
    id: `m${n}`, at: new Date(Date.UTC(2026, 11, 20, 10, n)).toISOString(), date: '2026-12-20', seasonId: 's', dayId: 'd', entryId: 'e', activityId: 'a',
    playlistId: 11, mode: 'Ranked 2s', accountId: 'acc1', result: won ? 'win' : 'loss', teamScore: score[0], opponentScore: score[1], source: 'game',
    ...(player && isPrivate && vs ? { opponents: [player], friendIds: ['f1'] } : {}),
    ...(player && !(isPrivate && vs) ? { others: [{ ...player, ...(mate ? { mate: true } : {}) }] } : {}),
    ...x,
  });
}
let data: AppData;
beforeEach(() => {
  n = 0;
  data = createDefaultData();
  data.friends = [structuredClone(sam)];
  data.accounts = ['Main', 'Smurf'].map((label, i) => ({ id: `acc${i + 1}`, label, platform: 'epic', inGameNames: [], primaryIds: [], liveGame: true, color: '#123456', createdAt: '' }));
});
const t = () => together(data, data.friends![0]);

describe('games with a friend', () => {
  it('keeps ranked, casual and private apart, per account of theirs and of yours', () => {
    game(data, { with: MAIN });
    game(data, { with: MAIN, accountId: 'acc2', score: [0, 2] });
    game(data, { with: ALT, playlistId: 2, mode: 'Casual 2s' });
    game(data, { vs: MAIN, playlistId: 53, mode: 'Honor Duel' });
    game(data, { vs: ALT, playlistId: 6, mode: 'Private Match' });
    game(data, {}); // without Sam
    const r = t();
    expect(r.games).toBe(5);
    expect(r.all).toEqual({ ranked: { games: 2, wins: 1, losses: 1 }, casual: { games: 2, wins: 2, losses: 0 }, private: { games: 1, wins: 1, losses: 0 } });
    expect(r.mates).toEqual({ games: 3, wins: 2, losses: 1 });
    expect(r.against).toEqual({ games: 1, wins: 1, losses: 0 });
    expect(r.accounts.map((a) => [a.name, a.platform, a.games])).toEqual([['SamMain', 'epic', 3], ['SamAlt', 'steam', 2]]);
    expect(r.accounts[0].mine.map((m) => [m.account?.label, m.all.ranked.games, m.all.casual.games])).toEqual([['Main', 1, 1], ['Smurf', 1, 0]]);
    // Every row adds up to the one above it.
    for (const kind of ['ranked', 'casual', 'private'] as const) {
      expect(r.accounts.reduce((s, a) => s + a.all[kind].games, 0)).toBe(r.all[kind].games);
      for (const a of r.accounts) expect(a.mine.reduce((s, m) => s + m.all[kind].games, 0)).toBe(a.all[kind].games);
    }
  });

  it('sorts games by kind', () => {
    expect(gameKind({ playlistId: 10, mode: 'Ranked 1s' })).toBe('ranked');
    expect(gameKind({ mode: 'Ranked 3s' })).toBe('ranked');
    expect(gameKind({ playlistId: 17, mode: 'Hoops' })).toBe('casual');
    expect(gameKind({ playlistId: 6, mode: 'Private Match' })).toBe('private');
  });

  it('counts only private 1v1s as 1v1s, with the ones counted by hand', () => {
    game(data, { vs: MAIN, playlistId: 6, mode: 'Private Match', score: [1, 4] });
    game(data, { vs: ALT, playlistId: 6, mode: 'Private Match', score: [5, 2] });
    game(data, { vs: MAIN, playlistId: 6, mode: 'Private Match', score: [3, 2] });
    // A 2v2 against them, one with them, and one against two friends.
    game(data, { playlistId: 6, mode: 'Private Match', opponents: [{ name: 'SamMain', primaryId: MAIN }, { name: 'x' }], friendIds: ['f1'] });
    game(data, { with: MAIN, playlistId: 6, mode: 'Private Match' });
    game(data, { playlistId: 6, mode: 'Private Match', opponents: [{ name: 'SamMain', primaryId: MAIN }], friendIds: ['f1', 'f2'] });
    expect(data.matches.filter((m) => isDuel(m, 'f1'))).toHaveLength(3);
    expect(t().duels).toEqual({ games: 3, wins: 2, losses: 1, byHand: 0, goalsFor: 9, goalsAgainst: 8, streak: { result: 'win', count: 2 }, last: ['loss', 'win', 'win'] });
    data.friends![0].extraLosses = 2;
    expect(t().duels).toMatchObject({ wins: 2, losses: 3, byHand: 2, games: 5 });
  });

  it('finds the best streak, the most played mode, the biggest day and what they do to your win rate', () => {
    for (const s of [[2, 0], [2, 0], [0, 1], [2, 0], [2, 0], [2, 0], [1, 0], [0, 3], [2, 0], [2, 0]] as [number, number][]) game(data, { with: MAIN, score: s });
    game(data, { with: MAIN, playlistId: 13, mode: 'Ranked 3s', date: '2026-12-21' });
    expect(t()).toMatchObject({ bestStreak: 4, topMode: { mode: 'Ranked 2s', games: 10 }, bestDay: { date: '2026-12-20', games: 10 }, first: '2026-12-20', last: '2026-12-21' });
    expect(t().better).toBeUndefined();
    for (let i = 0; i < 10; i++) game(data, { score: i < 5 ? [1, 0] : [0, 1] });
    for (let i = 0; i < 10; i++) game(data, { playlistId: 10, mode: 'Ranked 1s', score: [0, 1] }); // a mode you never play together
    expect(t().better).toEqual({ together: 9 / 11, without: 0.5 });
  });

  it('is empty without games', () => {
    game(data, {});
    expect(t()).toMatchObject({ games: 0, accounts: [], bestStreak: 0 });
    expect(t().duels).toBeUndefined();
  });
});

describe('the profile', () => {
  const p: LbPlayer = { name: 'Sam', level: 5, me: false, joined: '2026-12-10', season: { hours: 1, games: 2, wins: 1, losses: 1 }, all: { hours: 1, games: 2, wins: 1, losses: 1 }, shared: true, tag: 'tag-sam', activities: [{ name: 'Aerials', hours: 2 }] };
  // renderToStaticMarkup reads the store's first state.
  const html = (x: Partial<LbPlayer> = {}) => {
    (useStore.getInitialState() as any).data = data;
    return renderToStaticMarkup(createElement(PlayerProfile, { p: { ...p, ...x } })).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  };

  it('shows your numbers after theirs, only for friends', () => {
    game(data, { with: MAIN });
    game(data, { with: ALT, playlistId: 2, mode: 'Casual 2s', score: [0, 1] });
    game(data, { vs: MAIN, playlistId: 6, mode: 'Private Match', score: [4, 1] });
    game(data, { vs: MAIN, playlistId: 6, mode: 'Private Match', score: [4, 3] });
    const text = html();
    expect(text.indexOf('You and Sam')).toBeGreaterThan(text.indexOf('Most trained'));
    for (const s of ['Games together', 'As teammates', 'Ranked', 'Casual', 'Private 1v1s', 'You lead by 2', '2 wins in a row', 'goals 8 – 4', 'Show by account']) expect(text).toContain(s);
    expect(text).not.toMatch(/NaN|undefined|Infinity/);
    expect(html({ tag: 'somebody-else' })).not.toContain('You and Sam');
    expect(html({ me: true })).not.toContain('You and Sam');
  });

  it('says it when there are no games yet', () => {
    expect(html()).toContain('No games together in your journal yet');
  });
});

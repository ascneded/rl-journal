// 1.52: your own numbers with a friend, shown on their profile. Worked out from the games in your journal in which the
// friend was seen on any of their accounts, or (1.53) that are in both journals (lib/met.ts).
import type { Account, AppData, Friend, MatchRecord, Platform } from '../../shared/model';
import { playlistInfo } from '../../shared/playlists';
import { gamesTogether, isPrivateMatch, matchOutcome, otherPlayers, seenInGame, type GameTogether } from './friends';
import { platformFromId } from './sync';

export interface Tally {
  games: number;
  wins: number;
  losses: number;
}
export type GameKind = 'ranked' | 'casual' | 'private';
export type ByKind = Record<GameKind, Tally>;

const none = (): Tally => ({ games: 0, wins: 0, losses: 0 });
const kinds = (): ByKind => ({ ranked: none(), casual: none(), private: none() });
const add = (t: Tally, m: MatchRecord) => {
  const r = matchOutcome(m);
  t.games++;
  if (r === 'win') t.wins++;
  if (r === 'loss') t.losses++;
};
export const rate = (t: Tally): number | undefined => (t.wins + t.losses ? t.wins / (t.wins + t.losses) : undefined);

/** Everything that isn't ranked or a private match counts as casual (Honor Duel and the extra modes too). */
export function gameKind(m: Pick<MatchRecord, 'playlistId' | 'mode'>): GameKind {
  if (isPrivateMatch(m)) return 'private';
  return playlistInfo(m.playlistId).ranked || /^ranked\b/i.test(m.mode) ? 'ranked' : 'casual';
}

/** A private match of just you and this friend. */
export function isDuel(m: MatchRecord, friendId: string): boolean {
  if (!isPrivateMatch(m) || m.friendIds?.length !== 1 || m.friendIds[0] !== friendId) return false;
  if (m.others?.some((p) => p.mate) || m.met?.some((p) => p.mate)) return false;
  if (m.opponents) return m.opponents.length === 1;
  // An older game doesn't say how many were in it. 1.53: both journals together mostly do.
  return !m.met?.some((p) => !p.solo);
}

/** One of your friend's accounts, with each of yours that met it. */
export interface TheirAccount {
  key: string;
  /** Missing: games where the account isn't known (chosen by hand). */
  id?: string;
  /** 1.53: one of their accounts you haven't seen in a game yourself yet, so it has no name (1, 2, …). */
  unseen?: number;
  /** The in-game name it had last. */
  name?: string;
  platform: Platform;
  games: number;
  all: ByKind;
  mine: { account?: Account; games: number; all: ByKind }[];
}

export interface Duels extends Tally {
  /** Wins and losses among these that were counted by hand on the Friends page. */
  byHand: number;
  goalsFor: number;
  goalsAgainst: number;
  /** The same result in a row, up to the latest one. */
  streak?: { result: 'win' | 'loss'; count: number };
  /** The latest results, oldest first. */
  last: ('win' | 'loss')[];
}

export interface Together {
  games: number;
  all: ByKind;
  /** On the same team, and against each other, in online games. */
  mates: Tally;
  against: Tally;
  accounts: TheirAccount[];
  duels?: Duels;
  /** Your win rate as teammates and without them, in the same modes. Only with enough games of both. */
  better?: { together: number; without: number };
  /** Most wins in a row as teammates. */
  bestStreak: number;
  topMode?: { mode: string; games: number };
  bestDay?: { date: string; games: number };
  first?: string;
  last?: string;
}

const ENOUGH = 10;

function duelsWith(friend: Friend, games: GameTogether[]): Duels | undefined {
  const list = games.map((g) => g.match).filter((m) => isDuel(m, friend.id)); // newest first
  const byHand = (friend.extraWins ?? 0) + (friend.extraLosses ?? 0);
  if (!list.length && !byHand) return undefined;
  const out: Duels = { games: list.length + byHand, wins: friend.extraWins ?? 0, losses: friend.extraLosses ?? 0, byHand, goalsFor: 0, goalsAgainst: 0, last: [] };
  const results: ('win' | 'loss')[] = [];
  for (const m of list) {
    const r = matchOutcome(m);
    if (r !== 'unknown') results.push(r);
    out.goalsFor += m.teamScore ?? 0;
    out.goalsAgainst += m.opponentScore ?? 0;
  }
  out.wins += results.filter((r) => r === 'win').length;
  out.losses += results.filter((r) => r === 'loss').length;
  if (results.length) {
    const other = results.findIndex((r) => r !== results[0]);
    out.streak = { result: results[0], count: other < 0 ? results.length : other };
  }
  out.last = results.slice(0, 10).reverse();
  return out;
}

const most = <T,>(list: T[], key: (x: T) => string): [string, number] | undefined => {
  const n = new Map<string, number>();
  for (const x of list) n.set(key(x), (n.get(key(x)) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0];
};

function nameOf(data: AppData, account: string): string | undefined {
  for (let i = data.matches.length - 1; i >= 0; i--) {
    const p = otherPlayers(data.matches[i]).find((x) => x.primaryId?.trim().toLowerCase() === account);
    if (p) return p.name;
  }
  return undefined;
}

export function together(data: AppData, friend: Friend): Together {
  const games = gamesTogether(data, friend.primaryIds, friend.id); // newest first
  const out: Together = { games: games.length, all: kinds(), mates: none(), against: none(), accounts: [], bestStreak: 0 };
  const theirs = new Map<string, TheirAccount>();
  for (const { match, mate } of games) {
    const kind = gameKind(match);
    add(out.all[kind], match);
    if (kind !== 'private') add(mate ? out.mates : out.against, match);
    const p = seenInGame(match, friend.primaryIds);
    const id = p ? p.primaryId : match.met?.find((x) => x.player === friend.playerId)?.account;
    const key = id?.trim().toLowerCase() ?? '';
    let a = theirs.get(key);
    if (!a) theirs.set(key, (a = { key, id, platform: platformFromId(id), games: 0, all: kinds(), mine: [] }));
    a.name ??= p?.name;
    a.games++;
    add(a.all[kind], match);
    const account = data.accounts.find((x) => x.id === match.accountId);
    let mine = a.mine.find((x) => x.account === account);
    if (!mine) a.mine.push((mine = { account, games: 0, all: kinds() }));
    mine.games++;
    add(mine.all[kind], match);
  }
  // Most games first, unknown accounts last.
  out.accounts = [...theirs.values()].sort((a, b) => Number(!a.id) - Number(!b.id) || b.games - a.games);
  let unseen = 0;
  for (const a of out.accounts) {
    if (a.id?.startsWith('#')) a.unseen = ++unseen;
    // Its name from any game you saw it in, also one without this friend on your list yet.
    else if (a.id) a.name ??= nameOf(data, a.key);
  }
  for (const a of out.accounts) a.mine.sort((x, y) => Number(!x.account) - Number(!y.account) || y.games - x.games);
  out.duels = duelsWith(friend, games);
  if (!games.length) return out;

  const online = games.filter((g) => gameKind(g.match) !== 'private');
  const mates = online.filter((g) => g.mate).map((g) => g.match);
  let run = 0;
  for (const m of [...mates].reverse()) {
    const r = matchOutcome(m);
    if (r === 'win') out.bestStreak = Math.max(out.bestStreak, ++run);
    if (r === 'loss') run = 0;
  }
  const modes = new Set(mates.map((m) => m.mode));
  const met = new Set(games.map((g) => g.match.id));
  const without = none();
  for (const m of data.matches) if (modes.has(m.mode) && !met.has(m.id) && !isPrivateMatch(m)) add(without, m);
  if (out.mates.wins + out.mates.losses >= ENOUGH && without.wins + without.losses >= ENOUGH) out.better = { together: rate(out.mates)!, without: rate(without)! };

  const mode = most(online, (g) => g.match.mode);
  if (mode) out.topMode = { mode: mode[0], games: mode[1] };
  const day = most(games, (g) => g.match.date);
  if (day) out.bestDay = { date: day[0], games: day[1] };
  out.last = games[0].match.date;
  out.first = games[games.length - 1].match.date;
  return out;
}

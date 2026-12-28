// 1.55: games that aren't in the journal: found by comparing it with Rocket League's own log, and brought back.
import { REMOVED_GAMES_DAYS, REMOVED_GAMES_MAX, type AppData, type LiveMatchResult, type MatchRecord, type RemovedGame } from '../../shared/model';
import { gameKey, overAt, type GameHint, type GameOutcome, type GamesCheck, type GamesLookup, type LogGame } from '../../shared/games';
import { playlistInfo } from '../../shared/playlists';
import { activityById, addToDay, anyDayForDate, dayOfGame, findDay, findOrCreateActivity, gamesSection, hasDay, lateDay } from './journal';
import { accountForPlayer, applyLiveMatch, type SyncOutcome } from './sync';

const id = (guid?: string) => (guid ?? '').toUpperCase();

/** A game Rocket League says was played that the journal doesn't have. */
export interface MissingGame {
  guid: string;
  at: string;
  playlistId?: number;
  mode: string;
  accountId?: string;
  player?: string;
  arena?: string;
  points?: number;
  leftEarly: boolean;
  /** The day it goes to. */
  date: string;
  result: 'win' | 'loss' | 'unknown';
  mine?: number;
  theirs?: number;
  /** The final score when it's not known who won ([higher, lower]). */
  score?: [number, number];
  overtime?: boolean;
  /**
   * Why it isn't added without asking: 'hand' = that many games of this mode were added by hand on that day, so it may be there
   * already; 'account' = played on an account the journal doesn't know (someone else on this PC?).
   */
  doubt?: 'hand' | 'account';
  hand?: number;
  /** Everything about it, from what the app saw or a backup. */
  full?: LiveMatchResult;
  saved?: MatchRecord;
}

/** Left this soon: it never got going (or the connection failed), so it isn't a game. */
const LEFT_AT_ONCE_MS = 60_000;

/** Would this game be logged, had the app seen it? */
function counts(data: AppData, g: LogGame): boolean {
  const info = playlistInfo(g.playlistId);
  if (info.kind === 'practice' || (info.kind === 'private' && data.settings.ignorePrivateMatches)) return false;
  // Ended without a second on the clock: cancelled before kickoff.
  if (g.endedAt ? g.seconds === 0 : Date.parse(overAt(g)) - Date.parse(g.startedAt) < LEFT_AT_ONCE_MS) return false;
  const account = accountForPlayer(data.accounts, g.player ? { name: '', primaryId: g.player } : undefined);
  if (account && !account.liveGame) return false;
  // Someone else's duel, watched from the lobby (sync.ts doesn't log those either).
  if (!account && info.honorDuel && data.accounts.some((a) => a.liveGame)) return false;
  return hasDay(data, dayOfGame(data, overAt(g)));
}

/** A game the app missed the end of, whose winner the user can still say. */
export function askWhoWon(data: AppData, m: MatchRecord): boolean {
  if (m.result !== 'unknown' || !(m.cut || m.fromLog)) return false;
  return playlistInfo(m.playlistId).honorDuel ? data.settings.trackResultsHonorDuel : data.settings.trackResultsGames;
}

export interface GamesState {
  /** Games in Rocket League's log that count, and how many of them the journal has. */
  total: number;
  logged: number;
  missing: LogGame[];
}

/** Which of Rocket League's games the journal misses (not the ones the user deleted or left out). */
export function compareGames(data: AppData, games: LogGame[], now = Date.now()): GamesState {
  const have = new Set(data.matches.map((m) => id(m.guid)));
  const not = new Set([...(data.removedGames ?? []).map((r) => id(r.match.guid)), ...(data.gamesLeftOut ?? []).map(id)]);
  const out: GamesState = { total: 0, logged: 0, missing: [] };
  for (const g of games) {
    if (have.has(id(g.guid))) {
      out.total++;
      out.logged++;
    } else if (!not.has(id(g.guid)) && counts(data, g) && now - Date.parse(overAt(g)) > 2 * 60_000) {
      // (Just ended: the app is logging it right now.)
      out.total++;
      out.missing.push(g);
    }
  }
  return out;
}

const HINT_MS = 90_000;

/** Puts together what's known about a missing game. */
export function describeMissing(data: AppData, g: LogGame, look: GamesLookup): MissingGame {
  const at = overAt(g);
  const info = playlistInfo(g.playlistId);
  const account = accountForPlayer(data.accounts, g.player ? { name: '', primaryId: g.player } : undefined);
  const key = gameKey(g);
  const near = look.hints
    .filter((h) => Math.abs(Date.parse(h.at) - Date.parse(at)) < HINT_MS && (h.playlistId === undefined || h.playlistId === g.playlistId))
    .sort((a, b) => Math.abs(Date.parse(a.at) - Date.parse(at)) - Math.abs(Date.parse(b.at) - Date.parse(at)));
  const told: GameHint | undefined = near.find((h) => h.result);
  const scored = near.find((h) => h.scores && h.scores[0] !== h.scores[1]);
  const leftEarly = !g.endedAt;
  const m: MissingGame = {
    guid: g.guid,
    at,
    playlistId: g.playlistId,
    mode: data.activities.find((a) => a.key === info.key)?.name ?? info.mode,
    accountId: account?.id,
    player: g.player,
    arena: g.arena,
    points: g.points,
    leftEarly,
    date: dayOfGame(data, at),
    result: leftEarly ? 'loss' : told?.result ?? 'unknown',
    full: look.full.find((x) => gameKey(x) === key && !x.cut),
    saved: look.saved.find((x) => gameKey(x) === key),
  };
  if (!leftEarly && told?.mine !== undefined) {
    m.mine = told.mine;
    m.theirs = told.theirs;
  } else if (!leftEarly && scored?.scores) m.score = [Math.max(...scored.scores), Math.min(...scored.scores)];
  if (near.some((h) => h.overtime)) m.overtime = true;
  // From a backup or the app's own record: who won is known for sure.
  if (m.saved && m.saved.result !== 'unknown') m.result = m.saved.result;
  return m;
}

/** How many games of a mode were added by hand on a day (the ones no tracked game stands for). */
function handGames(data: AppData, date: string, playlistId?: number): number {
  const info = playlistInfo(playlistId);
  const day = anyDayForDate(data, date)?.day;
  const activity = data.activities.find((a) => a.key === info.key);
  if (!day || !activity) return 0;
  return day.entries
    .filter((e) => e.activityId === activity.id)
    .reduce((n, e) => n + Math.max(0, (e.amount ?? 0) - data.matches.filter((m) => m.entryId === e.id).length), 0);
}

/**
 * Marks the games that aren't added without asking. As many as were added by hand that day (first the ones without a known
 * result: the user typed theirs), and everything on an account the journal doesn't know.
 */
export function markDoubts(data: AppData, games: MissingGame[]): MissingGame[] {
  const hand = new Map<string, number>();
  const out = new Map<MissingGame, MissingGame>();
  const order = [...games].sort((a, b) => Number(b.result === 'unknown') - Number(a.result === 'unknown') || (a.at < b.at ? 1 : -1));
  for (const m of order) {
    if (!m.accountId && data.accounts.some((a) => a.liveGame)) {
      out.set(m, { ...m, doubt: 'account' });
      continue;
    }
    const key = `${m.date}|${playlistInfo(m.playlistId).key}`;
    const all = handGames(data, m.date, m.playlistId);
    const left = hand.get(key) ?? all;
    if (left > 0) out.set(m, { ...m, doubt: 'hand', hand: all });
    hand.set(key, left - 1);
  }
  return games.map((m) => out.get(m) ?? m);
}

/** Adds a missing game to the day it was played on. */
export function addMissing(data: AppData, m: MissingGame): boolean {
  if (data.matches.some((x) => id(x.guid) === id(m.guid) && x.playlistId === m.playlistId)) return false;
  if (m.saved) return bringBack(data, m.saved);
  // The app saw all of it: whether it counts is decided by that, not by the few facts in the log.
  if (m.full) return applyLiveMatch(data, m.full, { late: true }).logged;
  const account = data.accounts.find((a) => a.id === m.accountId);
  const [mine, theirs] = m.mine !== undefined ? [m.mine, m.theirs ?? 0] : m.score && m.result !== 'unknown' ? (m.result === 'win' ? m.score : [m.score[1], m.score[0]]) : [undefined, undefined];
  const { logged } = applyLiveMatch(
    data,
    {
      guid: m.guid,
      endedAt: m.at,
      playlistId: m.playlistId,
      arena: m.arena,
      winnerTeamNum: m.leftEarly || m.result === 'unknown' ? undefined : m.result === 'win' ? 0 : 1,
      leftEarly: m.leftEarly,
      overtime: !!m.overtime,
      teams: mine === undefined ? [] : [{ teamNum: 0, score: mine }, { teamNum: 1, score: theirs! }],
      players: [],
      localPlayer: { name: account?.inGameNames[account.inGameNames.length - 1] ?? '', primaryId: m.player, teamNum: 0 },
    },
    { late: true, fromLog: true },
  );
  // Kept for when the user says who won.
  const match = logged && m.result === 'unknown' && m.score ? data.matches.find((x) => id(x.guid) === id(m.guid) && x.playlistId === m.playlistId) : undefined;
  if (match) match.finalScore = m.score;
  return logged;
}

/** Puts a deleted game back exactly as it was. */
export function bringBack(data: AppData, match: MatchRecord): boolean {
  if (data.matches.some((m) => m.id === match.id || (match.guid && gameKey(m) === gameKey(match)))) return false;
  const home = findDay(data, match.seasonId, match.dayId);
  const where = home ? { season: data.seasons.find((s) => s.id === match.seasonId)!, day: home } : lateDay(data, match.date);
  if (!where) return false;
  const info = playlistInfo(match.playlistId);
  const activity = activityById(data, match.activityId) ?? findOrCreateActivity(data, gamesSection(data).id, match.mode || info.mode, 'amount', info.key);
  const { entry } = addToDay(
    where.day,
    {
      activityId: activity.id,
      measure: 'amount',
      amount: 1,
      wins: match.result === 'win' ? 1 : 0,
      losses: match.result === 'loss' ? 1 : 0,
      auto: { source: 'game', accountId: data.accounts.some((a) => a.id === match.accountId) ? match.accountId : undefined },
    },
    data.settings.splitAccounts,
  );
  insertMatch(data, { ...match, seasonId: where.season.id, dayId: where.day.id, date: where.day.date, entryId: entry.id, activityId: activity.id });
  data.removedGames = (data.removedGames ?? []).filter((r) => r.match.id !== match.id);
  if (!data.removedGames.length) delete data.removedGames;
  return true;
}

/** Tracked games are kept in the order they were played. */
export function insertMatch(data: AppData, match: MatchRecord) {
  let i = data.matches.length;
  while (i > 0 && data.matches[i - 1].at > match.at) i--;
  data.matches.splice(i, 0, match);
}

/** After any change: games that aren't there any more are kept in "deleted games" for a while. Returns how many. */
export function keepRemovedGames(before: AppData, after: AppData, now = new Date()): number {
  if (before.matches === after.matches) return 0;
  const left = new Set(after.matches.map((m) => m.id));
  const gone = before.matches.filter((m) => !left.has(m.id));
  if (!gone.length) return 0;
  const still = new Set(after.matches.filter((m) => m.guid).map(gameKey));
  const removed: RemovedGame[] = gone.filter((m) => !m.guid || !still.has(gameKey(m))).map((match) => ({ match, at: now.toISOString() }));
  if (!removed.length) return 0;
  const since = now.getTime() - REMOVED_GAMES_DAYS * 86_400_000;
  after.removedGames = [...removed.reverse(), ...(after.removedGames ?? [])].filter((r) => Date.parse(r.at) > since).slice(0, REMOVED_GAMES_MAX);
  return removed.length;
}

/** What to tell the main process about a game it handed over. */
export const outcomeOf = (o: SyncOutcome): GameOutcome => (o.logged ? 'logged' : o.noDay ? 'no season' : 'not logged');

/** The games to compare with the journal, after logWaiting: without the ones that turned out not to count. */
export function gamesAfter(check: GamesCheck, done: { key: string; outcome: GameOutcome }[]): LogGame[] {
  const count = new Set(done.filter((o) => o.outcome !== 'not logged').map((o) => o.key));
  const out = new Set(check.open.filter((g) => !count.has(gameKey(g))).map((g) => id(g.guid)));
  const listed = new Set(check.games.map((g) => id(g.guid)));
  return [
    ...check.games.filter((g) => !out.has(id(g.guid))),
    ...check.open.filter((g) => !out.has(id(g.guid)) && !listed.has(id(g.guid))).map((g) => ({ guid: id(g.guid), playlistId: g.playlistId, startedAt: g.endedAt, endedAt: g.endedAt, player: g.localPlayer?.primaryId })),
  ];
}

/** Finished games the app saw that never made it into the journal: they're logged now. Returns what became of each. */
export function logWaiting(data: AppData, check: GamesCheck): { key: string; outcome: GameOutcome }[] {
  const not = new Set((data.removedGames ?? []).map((r) => gameKey(r.match)));
  return check.open.map((g) => {
    const key = gameKey(g);
    if (not.has(key) || data.matches.some((m) => gameKey(m) === key)) return { key, outcome: 'known' as const };
    return { key, outcome: outcomeOf(applyLiveMatch(data, g, { late: true })) };
  });
}

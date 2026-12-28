// 1.53: games with friends that don't say so themselves. The app only saves who else was in a game since 1.46, but every
// game has an id that's the same for everybody in it. So a friend whose own journal has the same game was in it too: the
// leaderboard compares scrambled ids (server/worker.ts) and this file writes the result into your games.
import type { LbGame, LbSharedGame } from '../../shared/leaderboard';
import type { AppData, Friend, MatchRecord, MetFriend } from '../../shared/model';
import { HONOR_DUEL_KEY, playlistInfo } from '../../shared/playlists';
import { isPrivateMatch, realId, seenInGame } from './friends';

/**
 * Whether you seem to have played a private match alone. Older games don't say how many were in it, but nobody gets an
 * assist without a teammate. (Goals: one more for the team than your own can be an own goal of the other side.)
 */
export function soloGame(m: MatchRecord): boolean {
  if (m.others?.some((p) => p.mate)) return false;
  if (m.opponents?.length) return m.opponents.length === 1;
  return !m.me?.assists && !(m.me && m.teamScore !== undefined && m.teamScore - m.me.goals > 1);
}

const team = (n: number | undefined) => (n === 0 || n === 1 ? n : undefined);

/** Every game in the journal that has an id: the account and the team you played on, nothing else about it. */
export function gamesToSend(data: AppData): LbGame[] {
  const out = new Map<string, LbGame>();
  const accounts = new Map(data.accounts.map((a) => [a.id, a.primaryIds.find(realId)]));
  for (const m of data.matches) {
    if (!m.guid || playlistInfo(m.playlistId).kind === 'practice') continue;
    const account = realId(m.me?.primaryId) ?? (m.accountId ? accounts.get(m.accountId) : undefined);
    out.set(m.guid, {
      guid: m.guid,
      ...(account ? { account } : {}),
      ...(team(m.me?.teamNum) !== undefined ? { team: team(m.me?.teamNum) } : {}),
      solo: soloGame(m),
    });
  }
  return [...out.values()];
}

const ONE_ON_ONE = new Set(['ranked-1s', 'casual-1s', HONOR_DUEL_KEY]);

/** Were you on the same team? */
export function sameTeam(m: Pick<MatchRecord, 'playlistId'>, mine: LbGame['team'], theirs: LbGame['team']): boolean {
  if (mine !== undefined && theirs !== undefined) return mine === theirs;
  // A few games were saved without your team. Friends in an online game nearly always queued together, except in a 1v1.
  return !isPrivateMatch(m) && !ONE_ON_ONE.has(playlistInfo(m.playlistId).key);
}

const key = (x: MetFriend | undefined) => x && [x.player, !!x.mate, x.account ?? '', !!x.solo].join(' ');

/** What the shared games change: the new list of friends for each game (by match id). Games of others are left out. */
function changes(data: AppData, shared: LbSharedGame[]) {
  const byGuid = new Map(data.matches.filter((m) => m.guid).map((m) => [m.guid!, m]));
  const mine = new Map(gamesToSend(data).map((g) => [g.guid, g]));
  const friends = new Map((data.friends ?? []).filter((f) => f.playerId).map((f) => [f.playerId!, f]));
  const out = new Map<string, MetFriend[]>();
  const fresh = new Map<Friend, number>();
  for (const g of shared) {
    const [friend, m, me] = [friends.get(g.id), byGuid.get(g.guid), mine.get(g.guid)];
    // The players saved with a game know better.
    if (!friend || !m || !me || seenInGame(m, friend.primaryIds)) continue;
    const mate = sameTeam(m, me.team, g.team);
    const next: MetFriend = { player: g.id, ...(mate ? { mate } : {}), ...(g.account ? { account: g.account } : {}), ...(!mate && me.solo && g.solo ? { solo: true } : {}) };
    const now = out.get(m.id) ?? m.met ?? [];
    const old = now.find((x) => x.player === g.id);
    if (key(old) === key(next)) continue;
    if (!old) fresh.set(friend, (fresh.get(friend) ?? 0) + 1);
    out.set(m.id, [...now.filter((x) => x.player !== g.id), next]);
  }
  return { out, fresh };
}

/** The private matches nobody was chosen for yet, but in which friends were on the other team. */
function versus(data: AppData, met: (m: MatchRecord) => MetFriend[] | undefined): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const m of data.matches) {
    if (m.friendIds || !isPrivateMatch(m)) continue;
    const ids = (met(m) ?? []).filter((x) => !x.mate).map((x) => data.friends?.find((f) => f.playerId === x.player)?.id);
    const known = ids.filter((id): id is string => !!id);
    if (known.length) out.set(m.id, known);
  }
  return out;
}

/** Writes the shared games into the journal. Gives back how many games were found per friend, or null if nothing changes. */
export function applyShared(data: AppData, shared: LbSharedGame[], mutate: (fn: (d: AppData) => void) => void): { name: string; games: number }[] | null {
  const { out, fresh } = changes(data, shared);
  const chosen = versus(data, (m) => out.get(m.id) ?? m.met);
  if (!out.size && !chosen.size) return null;
  mutate((d) => {
    for (const m of d.matches) {
      const met = out.get(m.id);
      if (met) m.met = met;
      const ids = chosen.get(m.id);
      if (ids) m.friendIds = ids;
    }
  });
  return [...fresh].map(([f, games]) => ({ name: f.name, games })).sort((a, b) => b.games - a.games);
}

// Applies finished live-game matches to the journal.
// All functions mutate the given draft and return what happened, for notifications.
import type { Account, AppData, AppNotification, LiveMatchResult, LocalPlayer, MatchPlayer, MatchRecord, Platform } from '../../shared/model';
import { playlistInfo } from '../../shared/playlists';
import { isoFromTimestamp } from './dates';
import { uid } from './format';
import { friendById, friendRecord, newMatchFriends, playedText, realId, versusText } from './friends';
import { addToDay, autoEndDay, currentDate, dayNumber, dayOfGame, deleteMatch, ensureSyncDay, lateDay, findOrCreateActivity, gamesSection, SECTION_COLORS, seasonLabel } from './journal';

export interface SyncOutcome {
  logged: boolean;
  /** There is no season for the day it was played on. */
  noDay?: boolean;
  notification?: AppNotification;
}

/** Adds a notification (newest first, the last 150 kept). */
export function notify(data: AppData, n: Omit<AppNotification, 'id' | 'at' | 'read'>): AppNotification {
  const full: AppNotification = { id: uid(), at: new Date().toISOString(), read: false, ...n };
  data.notifications.unshift(full);
  if (data.notifications.length > 150) data.notifications.length = 150;
  return full;
}

const same = (a?: string, b?: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

const UNNAMED = 'My account';

/** The account a player belongs to (by linked platform id first, then by in-game name). */
export function accountForPlayer(accounts: Account[], p: LocalPlayer | undefined): Account | undefined {
  if (!p) return undefined;
  return (
    (p.primaryId && accounts.find((a) => a.primaryIds.some((id) => same(id, p.primaryId)))) ||
    accounts.find((a) => a.inGameNames.some((n) => same(n, p.name)))
  );
}

/** Find which configured account (if any) played in this match, by names / ids only. */
export function identifyMe(accounts: Account[], players: MatchPlayer[]): { account: Account; player: MatchPlayer } | null {
  for (const account of accounts.filter((a) => a.liveGame)) {
    const player = players.find((p) => accountForPlayer([account], p));
    if (player) return { account, player };
  }
  return null;
}

export function platformFromId(primaryId?: string): Platform {
  const p = (primaryId ?? '').split('|')[0].toLowerCase();
  if (p === 'epic') return 'epic';
  if (p === 'steam') return 'steam';
  if (p.startsWith('ps')) return 'psn';
  if (p.startsWith('xbox')) return 'xbl';
  if (p === 'switch') return 'switch';
  return 'other';
}

/**
 * Who played this match on this PC. The game reports the player the camera follows (you),
 * which is matched to an account. A player seen for the first time becomes a new account.
 */
function resolveMe(
  data: AppData,
  result: LiveMatchResult,
  honorDuel = false,
): { account?: Account; player?: MatchPlayer; created?: boolean; watched?: string } {
  const local = result.localPlayer;
  if (local) {
    const player =
      result.players.find((p) => (local.primaryId && same(p.primaryId, local.primaryId)) || (same(p.name, local.name) && p.teamNum === local.teamNum)) ??
      ({ name: local.name, primaryId: local.primaryId, teamNum: local.teamNum, score: 0, goals: 0, assists: 0, saves: 0, shots: 0, demos: 0 } as MatchPlayer);
    const id = local.primaryId ?? player.primaryId;
    let account = accountForPlayer(data.accounts, { name: local.name, primaryId: id });
    let created = false;
    // Honor Duels are played in a lobby after a match, where friends watch them. The camera then
    // follows one of the players, so an unknown player there is someone else, not a new account.
    if (!account && honorDuel && data.accounts.some((a) => a.liveGame)) {
      const me = identifyMe(data.accounts, result.players);
      return me ? { account: me.account, player: me.player } : { watched: local.name || 'Someone else' };
    }
    if (!account) {
      account = {
        id: uid(),
        label: local.name || UNNAMED,
        platform: platformFromId(id),
        inGameNames: local.name ? [local.name] : [],
        primaryIds: id ? [id] : [],
        liveGame: true,
        color: SECTION_COLORS[data.accounts.length % SECTION_COLORS.length],
        createdAt: new Date().toISOString(),
      };
      data.accounts.push(account);
      created = true;
    } else {
      // Remember the platform id / current name so renames keep matching.
      if (id && !account.primaryIds.some((x) => same(x, id))) account.primaryIds.push(id);
      // (Only known by its id so far, from Rocket League's log: now it has a name.)
      if (local.name && !account.inGameNames.length && account.label === UNNAMED) account.label = local.name;
      if (local.name && !account.inGameNames.some((n) => same(n, local.name))) account.inGameNames.push(local.name);
      if (account.platform === 'other' && id) account.platform = platformFromId(id);
    }
    return { account, player, created };
  }
  const me = identifyMe(data.accounts, result.players);
  return me ? { account: me.account, player: me.player } : {};
}

export interface ApplyOptions {
  /** Not a game that just ended: it goes to the day it was played on, without a notice of its own. */
  late?: boolean;
  /** Only known from Rocket League's log: there are no stats. */
  fromLog?: boolean;
}

export function applyLiveMatch(data: AppData, result: LiveMatchResult, opts: ApplyOptions = {}): SyncOutcome {
  const settings = data.settings;
  const info = playlistInfo(result.playlistId);
  // Only online / LAN matches have a match id. Freeplay, training and offline games never count.
  if (!result.guid || info.kind === 'practice') return { logged: false };
  // Watching someone else's game (e.g. an Honor Duel between two others in the lobby) never counts.
  if (result.spectated) return { logged: false };
  if (info.kind === 'private' && settings.ignorePrivateMatches) return { logged: false };
  const before = data.matches.find((m) => m.guid?.toUpperCase() === result.guid!.toUpperCase() && m.playlistId === result.playlistId);
  // Logged without its end or its stats, and here's all of it: this one replaces it.
  const better = !!before && (!!before.cut || !!before.fromLog) && !result.cut && !opts.fromLog && !result.notStarted;
  if (before && !better) return { logged: false };
  // Cancelled before kickoff (e.g. a player didn't join): nobody played, so it isn't a game.
  if (result.notStarted) {
    if (!opts.late) notify(data, {
      kind: 'info',
      title: `${info.mode} game not logged`,
      body: "The match ended before it got going (no touches, goals or clock time), like a match that's cancelled because a player didn't join.",
    });
    return { logged: false };
  }

  if (result.players.length && !opts.late) {
    settings.lastMatchPlayers = result.players.map((p) => ({ name: p.name, primaryId: p.primaryId }));
  }
  const { account, player, created, watched } = resolveMe(data, result, !!info.honorDuel);
  if (watched) {
    // Only in the bell, no pop-up: most likely the user was watching a friend's duel.
    if (!opts.late) notify(data, {
      kind: 'info',
      title: 'Honor Duel not logged',
      body: `${watched} played it, and that's not one of your accounts, so you were probably watching. If it was you, add that name to your account in Accounts.`,
    });
    return { logged: false };
  }
  if (account && !account.liveGame) return { logged: false };
  if (before) deleteMatch(data, before.id);
  if (account && player && !opts.late) {
    const local = result.localPlayer;
    settings.lastLocalPlayer = local ? { name: local.name, primaryId: local.primaryId ?? player.primaryId } : { name: player.name, primaryId: player.primaryId };
  }

  let outcome: 'win' | 'loss' | 'unknown' = 'unknown';
  let teamScore: number | undefined;
  let opponentScore: number | undefined;
  if (player && player.teamNum >= 0) {
    const mine = result.teams.find((t) => t.teamNum === player.teamNum);
    const theirs = result.teams.find((t) => t.teamNum !== player.teamNum);
    teamScore = mine?.score;
    opponentScore = theirs?.score;
    // The end wasn't seen: the last score the app saw isn't the final one.
    if (result.cut) teamScore = opponentScore = undefined;
    if (result.leftEarly) outcome = 'loss';
    else if (result.winnerTeamNum !== undefined && result.winnerTeamNum >= 0) outcome = result.winnerTeamNum === player.teamNum ? 'win' : 'loss';
    else if (teamScore !== undefined && opponentScore !== undefined && teamScore !== opponentScore) outcome = teamScore > opponentScore ? 'win' : 'loss';
  }
  const trackResults = info.honorDuel ? settings.trackResultsHonorDuel : settings.trackResultsGames;
  if (!trackResults) outcome = 'unknown';

  // The current day: a game after midnight still goes to the day that's open (unless days end at midnight).
  // (Days that end at a set time: this game may be the first one after it.)
  if (!opts.late) autoEndDay(data, new Date(result.endedAt));
  const played = isoFromTimestamp(result.endedAt);
  const date = opts.late ? dayOfGame(data, result.endedAt) : currentDate(settings, played);
  if (settings.endDayManually && !opts.late) settings.openDay = date;
  const target = opts.late ? lateDay(data, date) : ensureSyncDay(data, date);
  if (!target && opts.late) return { logged: false, noDay: true };
  if (!target) {
    const n = notify(data, {
      kind: 'error',
      title: 'Game not logged',
      body: `A ${info.mode} game finished, but there is no active season for ${date}. Create or reopen a season.`,
    });
    return { logged: false, noDay: true, notification: n };
  }
  const activity = findOrCreateActivity(data, gamesSection(data).id, info.mode, 'amount', info.key);
  const { entry } = addToDay(target.day, {
    activityId: activity.id,
    measure: 'amount',
    amount: 1,
    ...(trackResults ? { wins: outcome === 'win' ? 1 : 0, losses: outcome === 'loss' ? 1 : 0 } : {}),
    auto: { source: 'game', accountId: account?.id },
  }, settings.splitAccounts);

  // 1.32: private matches remember who was on the other team, to keep score against friends.
  const opponents =
    info.kind === 'private' && player
      ? result.players.filter((p) => p.teamNum !== player.teamNum && (p.teamNum === 0 || p.teamNum === 1)).map((p) => ({ name: p.name, primaryId: p.primaryId }))
      : [];
  const friendIds = info.kind === 'private' && !opts.fromLog ? newMatchFriends(data, opponents, date) : undefined;
  // 1.44: everyone else in the game, to know which games were played with friends and RL Journal players.
  const others = player
    ? result.players
        .filter((p) => realId(p.primaryId) && !same(p.primaryId, player.primaryId) && (p.teamNum === 0 || p.teamNum === 1) && (info.kind !== 'private' || p.teamNum === player.teamNum))
        .map((p) => ({ name: p.name, primaryId: p.primaryId, ...(p.teamNum === player.teamNum ? { mate: true } : {}) }))
    : [];
  const match: MatchRecord = {
    id: uid(),
    guid: result.guid,
    at: result.endedAt,
    date,
    seasonId: target.season.id,
    dayId: target.day.id,
    entryId: entry.id,
    activityId: activity.id,
    accountId: account?.id,
    playlistId: result.playlistId,
    mode: activity.name,
    arena: result.arena,
    result: outcome,
    leftEarly: result.leftEarly || undefined,
    me: opts.fromLog ? undefined : player,
    teamScore,
    opponentScore,
    overtime: result.overtime || undefined,
    ...(opponents.length ? { opponents } : {}),
    ...(friendIds ? { friendIds } : {}),
    ...(others.length ? { others } : {}),
    ...(result.cut ? { cut: true } : {}),
    ...(opts.fromLog ? { fromLog: true } : {}),
    source: 'game',
  };
  if (opts.late) {
    // Tracked games are kept in the order they were played.
    let i = data.matches.length;
    while (i > 0 && data.matches[i - 1].at > match.at) i--;
    data.matches.splice(i, 0, match);
    return { logged: true };
  }
  data.matches.push(match);

  const score = teamScore !== undefined && opponentScore !== undefined ? ` ${teamScore}–${opponentScore}` : '';
  const res =
    result.cut ? 'The app missed the end. Click to say who won' : outcome === 'win' ? `Win${score}` : outcome === 'loss' ? (result.leftEarly ? 'Forfeit (loss)' : `Loss${score}`) : score ? `Score${score}` : 'Game';
  const who = account ? ` · ${account.label}` : '';
  // Private match: the score with that friend, or a reminder to choose who it was.
  const friend = friendIds?.length === 1 ? friendById(data, friendIds[0]) : undefined;
  const h2h = friend && friendRecord(data, friend);
  const vs = h2h ? ` · vs ${h2h.friend.name}, now ${h2h.wins}–${h2h.losses}` : friendIds ? ` · ${versusText(data, friendIds)}` : '';
  const known = playedText(data, match);
  const choose = info.kind === 'private' && !friendIds;
  const open = date < played ? ' (the day is still open)' : date > played ? ' (next day: today was ended)' : '';
  const n = notify(data, {
    kind: 'sync',
    title: `${activity.name} game logged`,
    body: `${res}${vs}${known ? ` · ${known}` : ''}${who} → ${seasonLabel(target.season)}, Day ${dayNumber(target.season, target.day)}${target.created ? ' (day added)' : ''}${open}${choose ? '. Click to choose who you played against.' : ''}`,
    target: { seasonId: target.season.id, dayId: target.day.id },
    ...(choose ? { page: 'friends' as const } : result.cut ? { page: 'games' as const } : {}),
  });
  if (created && account) {
    notify(data, {
      kind: 'info',
      title: `New account: ${account.label}`,
      body: 'Detected from the game and added to Accounts. Rename it there if you like.',
    });
  }
  return { logged: true, notification: n };
}

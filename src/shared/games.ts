// 1.55: checking the journal against Rocket League's own log, so no game stays missing.
import type { LiveMatchResult, MatchRecord } from './model';

/** An online match in Rocket League's own log (TAGame/Logs). */
export interface LogGame {
  /** The match id: the same one the Stats API gives, so a game is recognized for sure. */
  guid: string;
  playlistId?: number;
  arena?: string;
  startedAt: string;
  /** The match ended while the player was in it. */
  endedAt?: string;
  /** The player left (or lost the connection) before it ended. */
  leftAt?: string;
  /** Platform id of the player on this PC ("Epic|…|0"). */
  player?: string;
  /** Their points. */
  points?: number;
  /** How long they played, in seconds. */
  seconds?: number;
}

/** What else is known about a game from around that time (main.log, or a "game logged" notice in a backup). */
export interface GameHint {
  at: string;
  playlistId?: number;
  /** The final score by team, when it's not known which team the player was on. */
  scores?: [number, number];
  result?: 'win' | 'loss';
  mine?: number;
  theirs?: number;
  overtime?: boolean;
}

/** What the main process found out. */
/** What became of a finished game: 'no season' = it's added once there's a season for that day. */
export type GameOutcome = 'logged' | 'known' | 'not logged' | 'no season';

export interface GamesCheck {
  /** Rocket League's log folder was found and read. */
  found: boolean;
  /** Since when the logs go back (Rocket League keeps about a week). */
  from?: string;
  /** The matches in Rocket League's log, and the ones the app logged before. */
  games: LogGame[];
  /** Finished games the app saw that the journal never confirmed. */
  open: LiveMatchResult[];
}

export interface GamesLookup {
  /** Everything the app saw of the game. */
  full: LiveMatchResult[];
  /** The game as it was in a backup of the journal. */
  saved: MatchRecord[];
  hints: GameHint[];
}

export const gameKey = (g: { guid?: string; playlistId?: number }) => `${(g.guid ?? '').toUpperCase()}|${g.playlistId ?? ''}`;

/** When a game was over. */
export const overAt = (g: LogGame) => g.endedAt ?? g.leftAt ?? g.startedAt;

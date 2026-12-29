// 1.43 (owner's wish): the shared leaderboard. Optional: nothing is sent until the player joins with Discord.
// Only this summary leaves the PC: a name, the rank, the day you're on, and per day the timed training minutes, ranked
// games, wins and losses. While the profile is shown also the profile and (1.53) the logged games as scrambled codes.
// The online part is server/worker.ts, in the owner's Cloudflare account.

/** The online part (server/, a Cloudflare Worker). Empty = the leaderboard doesn't show in the app at all. */
export const LEADERBOARD = { url: 'https://rl-journal-leaderboard.skullend.workers.dev' };

export const leaderboardOn = () => !!LEADERBOARD.url;

/** Where Discord's sign-in comes back to on this PC. */
export const LB_PORT = 47823;

/**
 * 1.50 (owner's wish): All time counts from the start of Rocket League season 25, for everybody. Days before it are
 * left out. server/schema.sql has the same date.
 */
export const LB_FROM = '2026-12-09';

/** 1.50 (owner's wish): the MVP of the day has the most training and ranked games: 1 point a minute, this many a game. */
export const LB_GAME_POINTS = 7;
export const lbPoints = (d: { minutes: number; games: number }) => d.minutes + LB_GAME_POINTS * d.games;
/** The first day with an MVP. */
export const LB_MVP_FROM = '2026-12-27';
/** 1.56 (owner's wish): the MVP is decided at this time the next morning at the latest, on the owner's clock. */
const LB_MVP_BY = { hour: 8, zone: 'Asia/Jerusalem' };
/** The moment (ms) the MVP of the day `date` is decided at the latest. */
export function mvpDeadline(date: string): number {
  const utc = Date.parse(date) + (24 + LB_MVP_BY.hour) * 3_600_000;
  const there = +new Intl.DateTimeFormat('en-US', { timeZone: LB_MVP_BY.zone, hour: 'numeric', hourCycle: 'h23' }).format(utc);
  return utc - (there - LB_MVP_BY.hour) * 3_600_000;
}

/** 1.57 (owner's wish): the MVP of the week. Weeks run Monday to Sunday and have the date of their Monday; this is the first one. */
export const LB_WEEK_FROM = '2026-12-28';
const DAY_MS = 86_400_000;
/** The Monday of the week `date` is in. */
export const lbWeek = (date: string) => new Date(Date.parse(date) - ((new Date(date).getUTCDay() + 6) % 7) * DAY_MS).toISOString().slice(0, 10);
/** `date` plus `days` days. */
export const lbAddDays = (date: string, days: number) => new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);

export interface LbDay {
  date: string;
  minutes: number;
  games: number;
  wins: number;
  losses: number;
}

/** A ranked reward title: the rank it's for and the Rocket League season. */
export type LbTitle = { level: number; season: number };

/** 1.44: what other players see when they open your profile (only while you share it). */
export interface LbProfile {
  picture?: string;
  /** The ranked reward title you show. */
  title?: { level: number; season: number };
  /** 1.60: the title you chose to show on the leaderboard itself (missing: none). */
  boardTitle?: LbTitle;
  /** Most trained activities, all time. */
  activities: { name: string; minutes: number }[];
  /** Your Rocket League account ids. They only leave the PC as hashes (src/main/leaderboard.ts). */
  accounts?: string[];
}

export interface LbSummary {
  level: number;
  days: LbDay[];
  /** 1.44 (owner's wish): the name of the journal's Profile page, also your name on the leaderboard. */
  name?: string;
  profile?: LbProfile;
  /** 1.52: the day you're on (the one before is ended). `ends`: when it ends by itself (missing: with End day). */
  open?: { date: string; ends?: number };
}

/** Limits of a shared profile (the app's own pictures are 256 px JPEGs, well under this). */
export const LB_PICTURE_MAX = 150_000;
export const LB_ACTIVITIES = 8;
/** Most connected accounts of one player, and most accounts asked about at once. */
export const LB_ACCOUNTS = 50;
export const LB_ASK = 500;
/** 1.53: most games sent, or asked about, at once. */
export const LB_GAME_ASK = 500;

/** 1.53: a game in your journal. Its id and your account only leave the PC as hashes (src/main/leaderboard.ts). */
export interface LbGame {
  guid: string;
  account?: string;
  /** The team you were on: 0 = blue, 1 = orange. */
  team?: 0 | 1;
  /** As far as the journal can tell you had no teammate. */
  solo: boolean;
}

/** 1.53: a game of yours that another connected player logged too, as they saw it. */
export interface LbSharedGame extends LbGame {
  /** The player's id for friends. `account` is "#…" while you haven't seen that account in a game yourself. */
  id: string;
}

/** 1.44: an account from your games that belongs to an RL Journal player. */
export interface LbFound {
  account: string;
  /** The player's id for friends: random, stays the same when they change their name. */
  id: string;
  name: string;
}

export interface LbRow {
  name: string;
  level: number;
  /** Whole hours of timed training. */
  hours: number;
  games: number;
  wins: number;
  losses: number;
  me: boolean;
  /** 1.45: averages a day over the last 7 days and this season. */
  weekMinutes: number;
  weekGames: number;
  seasonMinutes: number;
  seasonGames: number;
  /** 1.50: how many times they were the MVP of the day. */
  mvps?: number;
  /** 1.57: how many times they were the MVP of the week. */
  weeks?: number;
  /** 1.60: the ranked reward title they chose to show here (only while they share their profile). */
  title?: LbTitle;
}

/** 1.50: one player's day on the leaderboard. */
export interface LbDayRow {
  name: string;
  level: number;
  me: boolean;
  minutes: number;
  games: number;
  points: number;
  mvps: number;
  weeks?: number;
  title?: LbTitle;
}

/** The MVP of a day. `final`: everyone has ended that day (or it's past `mvpDeadline()`) and the reward is given; until then `waiting` = who hasn't yet. */
export interface LbMvp {
  date: string;
  name: string;
  me: boolean;
  minutes: number;
  games: number;
  points: number;
  final: boolean;
  waiting?: { name: string; me: boolean }[];
}

export type LbMvpWin = Pick<LbMvp, 'date' | 'minutes' | 'games' | 'points'>;

export interface LbToday {
  date: string;
  /** Best day first. */
  rows: LbDayRow[];
  /** The day before's MVP. */
  last?: LbMvp;
  /** The days you were the MVP, newest first (30 at most). */
  won: LbMvpWin[];
  /** How many times you were the MVP. */
  total: number;
}

/** 1.57: one player's week on the leaderboard. */
export interface LbWeekRow extends LbDayRow {
  /** Days with training or ranked games. */
  days: number;
}
/** A week you won. `date` = its Monday, `perDay` = your points from Monday to Sunday. */
export type LbWeekWin = LbMvpWin & { perDay: number[] };
export interface LbWeek {
  /** The Monday of the week. */
  date: string;
  /** Best week first. */
  rows: LbWeekRow[];
  /** The week before's MVP (`date` = its Monday). */
  last?: Omit<LbMvp, 'waiting'> & { days: number };
  /** The weeks you were the MVP, newest first (30 at most). */
  won: LbWeekWin[];
  total: number;
}

export type LbTotals = Pick<LbRow, 'hours' | 'games' | 'wins' | 'losses'>;

/** 1.44: a player's profile, as others see it. */
export interface LbPlayer {
  name: string;
  level: number;
  me: boolean;
  /** The day they joined. */
  joined: string;
  season: LbTotals;
  all: LbTotals;
  /** False: this player doesn't share a picture, title and activities. */
  shared: boolean;
  /** Their id for friends; missing while no Rocket League account is connected. */
  tag?: string;
  picture?: string;
  title?: { level: number; season: number };
  activities: { name: string; hours: number }[];
  /** 1.50: how many times they were the MVP of the day. */
  mvps?: number;
  /** 1.57: how many times they were the MVP of the week. */
  weeks?: number;
}

export interface LbStatus {
  /** 'needsName': signed in, but not on the board yet (the name was taken). */
  state: 'out' | 'signingIn' | 'needsName' | 'joined';
  name?: string;
  /** When the scores last reached the leaderboard. */
  lastSent?: string;
  /** Something is still waiting to be sent (it's tried again by itself). */
  waiting?: boolean;
  error?: string;
  /** 1.44: other players can see your picture, title and most trained activities. */
  share?: boolean;
  /** 1.44: the profile name that's already taken by somebody else, so the leaderboard still shows `name`. */
  nameTaken?: string;
  /** 1.44: one of your Rocket League accounts is already connected to somebody else. */
  accountTaken?: boolean;
}

export type LbBoard = { rows: LbRow[] } | { error: string };

export const openKey = (o: LbSummary['open']) => (o ? `${o.date} ${o.ends ?? ''}` : '');

/** How a day was last sent, to see whether it changed. */
export const dayKey = (d: LbDay) => [d.minutes, d.games, d.wins, d.losses].join(',');
const EMPTY = '0,0,0,0';

/**
 * The days that differ from what was sent before. A day that was sent but is gone from the journal goes out as
 * zeros, except when the journal is empty (a new PC or a fresh install must never wipe the scores).
 */
export function changedDays(days: LbDay[], sent: Record<string, string>): LbDay[] {
  const out = days.filter((d) => (sent[d.date] ?? EMPTY) !== dayKey(d));
  if (!days.length) return out;
  const have = new Set(days.map((d) => d.date));
  for (const [date, key] of Object.entries(sent)) if (!have.has(date) && key !== EMPTY) out.push({ date, minutes: 0, games: 0, wins: 0, losses: 0 });
  return out;
}

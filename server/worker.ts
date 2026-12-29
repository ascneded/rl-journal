// 1.43: the shared leaderboard's online part, a Cloudflare Worker with a D1 database.
// Discord only tells it who somebody is: it asks for the Discord id, keeps that, and throws the Discord keys away.
// A player can only change their own rows. Others see totals and averages, and (1.50) the day that's going on now and
// the MVP of the day before (1.52: and who still has to end that day), and (1.57) the same for the week; nobody can read anybody's older days. 1.53: about
// a single game somebody can only ask when they logged that same game themselves.
import { currentSeason, seasonCalendar } from '../src/shared/rlSeasons';
import { LB_ACCOUNTS, LB_ACTIVITIES, LB_ASK, LB_FROM, LB_GAME_ASK, LB_GAME_POINTS, LB_MVP_FROM, LB_PICTURE_MAX, LB_PORT, LB_WEEK_FROM, lbAddDays, lbPoints, lbWeek, mvpDeadline, type LbTitle, type LbToday, type LbWeek } from '../src/shared/leaderboard';

interface Statement {
  bind(...values: unknown[]): Statement;
  first<T = any>(): Promise<T | null>;
  all<T = any>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}
export interface Env {
  DB: { prepare(sql: string): Statement; batch(list: Statement[]): Promise<unknown> };
  DISCORD_CLIENT_ID: string;
  DISCORD_CLIENT_SECRET: string;
}

const APP = `http://127.0.0.1:${LB_PORT}/callback`;
const LOGIN_MS = 10 * 60_000;
const NAME_MAX = 40;
const MAX_DAYS = 400;
const MAX_BODY = 250_000;
/** Most games kept of one player. */
const MAX_GAMES = 30_000;

class Refuse extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const redirect = (url: string) => new Response(null, { status: 302, headers: { location: url, 'cache-control': 'no-store' } });
const base64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const bytes = (s: string) => new TextEncoder().encode(s);
const sha256 = async (s: string) => base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes(s))));
const randomKey = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

/** Signs the sign-in's `state`, so only sign-ins that started here come back in. */
async function sign(env: Env, s: string) {
  const key = await crypto.subtle.importKey('raw', bytes(`state:${env.DISCORD_CLIENT_SECRET}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return base64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes(s))));
}

async function login(url: URL, env: Env) {
  const challenge = url.searchParams.get('challenge') ?? '';
  if (!/^[\w-]{43}$/.test(challenge)) throw new Refuse('BAD_LOGIN');
  const body = `${challenge}.${Date.now() + LOGIN_MS}`;
  const q = new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, response_type: 'code', scope: 'identify', redirect_uri: `${url.origin}/callback`, state: `${body}.${await sign(env, body)}` });
  return redirect(`https://discord.com/oauth2/authorize?${q}`);
}

/** Discord sends the browser here; it goes on to the app on the player's own PC with a code that works once. */
async function callback(url: URL, env: Env) {
  const [challenge, until, mac] = (url.searchParams.get('state') ?? '').split('.');
  if (!mac || mac !== (await sign(env, `${challenge}.${until}`)) || Number(until) < Date.now()) return redirect(`${APP}?error=expired`);
  const code = url.searchParams.get('code');
  if (!code) return redirect(`${APP}?error=cancelled`);
  const agent = { 'user-agent': 'RL-Journal-Leaderboard (1.0)' };
  const res = await fetch('https://discord.com/api/oauth2/token', {
    method: 'POST',
    headers: { ...agent, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET, grant_type: 'authorization_code', code, redirect_uri: `${url.origin}/callback` }).toString(),
  });
  const token = res.ok ? ((await res.json()) as any).access_token : undefined;
  const who = token ? await fetch('https://discord.com/api/users/@me', { headers: { ...agent, authorization: `Bearer ${token}` } }) : undefined;
  const id = who?.ok ? ((await who.json()) as any).id : undefined;
  if (typeof id !== 'string' || !/^\d{5,25}$/.test(id)) {
    console.log('discord sign-in failed', res.status, who?.status);
    return redirect(`${APP}?error=discord`);
  }
  const once = randomKey();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM logins WHERE expires < ?').bind(Date.now()),
    env.DB.prepare('INSERT INTO logins (code_hash, discord_id, challenge, expires) VALUES (?, ?, ?, ?)').bind(await sha256(once), id, challenge, Date.now() + LOGIN_MS),
  ]);
  return redirect(`${APP}?code=${once}`);
}

/** The app that started the sign-in (only it knows the `verifier`) gets its key. */
async function token(body: any, env: Env) {
  const row = await env.DB.prepare('DELETE FROM logins WHERE code_hash = ? RETURNING discord_id, challenge, expires').bind(await sha256(String(body.code ?? ''))).first();
  if (!row || row.expires < Date.now() || row.challenge !== (await sha256(String(body.verifier ?? '')))) throw new Refuse('BAD_LOGIN');
  const key = randomKey();
  await env.DB.prepare('INSERT INTO sessions (key_hash, discord_id, created_at) VALUES (?, ?, ?)').bind(await sha256(key), row.discord_id, new Date().toISOString()).run();
  return { token: key };
}

export function cleanName(raw: unknown, max = NAME_MAX) {
  const name = String(raw ?? '')
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, '')
    .trim();
  return Array.from(name).slice(0, max).join('').trim();
}
const nameKey = (name: string) => name.normalize('NFKC').toLowerCase();

async function join(id: string, body: any, env: Env) {
  const name = cleanName(body.name);
  if (!name) throw new Refuse('NAME_EMPTY');
  const now = new Date().toISOString();
  try {
    await env.DB.prepare(
      'INSERT INTO players (id, name, name_key, joined_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4) ON CONFLICT (id) DO UPDATE SET name = excluded.name, name_key = excluded.name_key',
    )
      .bind(id, name, nameKey(name), now)
      .run();
  } catch (e) {
    if (/UNIQUE/i.test(String(e))) throw new Refuse('NAME_TAKEN');
    throw e;
  }
  return { name };
}

const whole = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : 0);
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Days as they're stored: impossible numbers cut down, days that can't exist left out. */
export function cleanDays(raw: unknown, now = Date.now()) {
  if (!Array.isArray(raw) || raw.length > MAX_DAYS) throw new Refuse('BAD_DAYS');
  const last = isoDay(now + 86_400_000);
  const out = new Map<string, { date: string; minutes: number; games: number; wins: number; losses: number }>();
  for (const d of raw) {
    const date = d?.date;
    if (typeof date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(date) || date < '2015-07-07' || date > last || Number.isNaN(Date.parse(date))) continue;
    const games = whole(d.games, 150);
    const wins = whole(d.wins, games);
    out.set(date, { date, minutes: whole(d.minutes, 960), games, wins, losses: whole(d.losses, games - wins) });
  }
  return [...out.values()];
}

/** 1.52: the day the player is on, and the moment it ends by itself (null: only when they press End day). */
export function cleanOpen(raw: any, now = Date.now()): { date: string; ends: number | null } | null {
  const date = raw?.date;
  if (typeof date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(date) || Number.isNaN(Date.parse(date)) || date > isoDay(now + 2 * DAY)) return null;
  const start = Date.parse(date);
  const ends = raw.ends;
  return { date, ends: Number.isInteger(ends) && ends > start - DAY && ends < start + 4 * DAY ? ends : null };
}

/** The rank and some days' totals. A day sent again replaces what it had, so nothing counts twice. */
async function send(id: string, body: any, env: Env) {
  if (!(await env.DB.prepare('SELECT 1 AS ok FROM players WHERE id = ?').bind(id).first())) throw new Refuse('NOT_JOINED');
  const days = cleanDays(body.days);
  const open = cleanOpen(body.open);
  const season = currentSeason(seasonCalendar(), isoDay(Date.now()));
  const sum = (col: string, from: string) => `(SELECT COALESCE(SUM(${col}), 0) FROM days WHERE player_id = ?1 AND date >= ${from})`;
  const cols = ['minutes', 'games', 'wins', 'losses'];
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO days (player_id, date, minutes, games, wins, losses)
       SELECT ?1, value ->> 'date', value ->> 'minutes', value ->> 'games', value ->> 'wins', value ->> 'losses' FROM json_each(?2) WHERE true
       ON CONFLICT (player_id, date) DO UPDATE SET minutes = excluded.minutes, games = excluded.games, wins = excluded.wins, losses = excluded.losses`,
    ).bind(id, JSON.stringify(days)),
    env.DB.prepare('DELETE FROM days WHERE player_id = ? AND minutes = 0 AND games = 0').bind(id),
    env.DB.prepare(
      `UPDATE players SET level = ?2, updated_at = ?3, season = ?4, ${cols.map((c) => `${c} = ${sum(c, '?6')}, s_${c} = ${sum(c, '?5')}`).join(', ')} WHERE id = ?1`,
    ).bind(id, Math.max(1, whole(body.level, 10)), new Date().toISOString(), season?.number ?? 0, season?.start ?? '9999', LB_FROM),
    ...(open ? [env.DB.prepare('INSERT INTO open_days (player_id, date, ends) VALUES (?1, ?2, ?3) ON CONFLICT (player_id) DO UPDATE SET date = excluded.date, ends = excluded.ends').bind(id, open.date, open.ends)] : []),
  ]);
  // Was this the last one to end the day? Then it's decided now.
  await settleMvps(env);
  await settleWeeks(env);
  return { ok: true };
}

const DAY = 86_400_000;
/**
 * 1.45 (owner's wish): averages a day, over the last 7 days (today counts, like for the ranks) and over the season:
 * its total divided by the days of the season so far (owner's wish, and the same as the journal's own daily average).
 */
export function dayAverages(
  recent: { date: string; minutes: number; games: number }[],
  season: { minutes: number; games: number; start?: string },
  utcToday: string,
) {
  // Where the player lives it can already be tomorrow.
  const today = recent.reduce((a, d) => (d.date > a ? d.date : a), utcToday);
  const between = (from: string) => Math.round((Date.parse(today) - Date.parse(from)) / DAY) + 1;
  const week = recent.filter((d) => between(d.date) <= 7);
  const sum = (k: 'minutes' | 'games') => week.reduce((n, d) => n + d[k], 0);
  const n = season.start ? Math.max(1, between(season.start)) : 1;
  const one = (x: number) => Math.round(x * 10) / 10;
  return { weekMinutes: Math.round(sum('minutes') / 7), weekGames: one(sum('games') / 7), seasonMinutes: Math.round(season.minutes / n), seasonGames: one(season.games / n) };
}

/** How many times `who` was the MVP of the day and of the week (SQL). */
const CROWNS = (who: string) => `(SELECT COUNT(*) FROM mvps WHERE player_id = ${who}) AS mvps, (SELECT COUNT(*) FROM week_mvps WHERE player_id = ${who}) AS weeks`;

/** 1.60 (owner's wish): the title they chose to show on the leaderboard (SQL); nothing unless they picked one. */
const TITLE = (who: string) => `(SELECT title FROM board_titles WHERE player_id = ${who}) AS title`;
const withTitle = ({ title, ...r }: any) => ({ ...r, ...(title ? { title: JSON.parse(title) as LbTitle } : {}) });

/** Best day first: points, then training, then who joined first. */
const BEST = `d.minutes + ${LB_GAME_POINTS} * d.games DESC, d.minutes DESC, p.joined_at, p.id`;

/**
 * 1.52 (wish): is the day `date` still waiting for this player? (SQL; p = the player, o = the day they're on.)
 * Yes until they end it: with End day, or at the time their days end by themselves. Everyone who used the app in the last
 * week is waited for, but never past `mvpDeadline()`. Apps older than 1.52 don't tell which day they're on: they're
 * waited for until then.
 */
const WAITS = (date: string, now: string) => `
  p.hidden = 0 AND NOT COALESCE(o.date > ${date} OR o.ends + (julianday(${date}) - julianday(o.date)) * ${DAY} <= ${now}, 0)
  AND julianday(p.updated_at) > ${now} / ${DAY}.0 + 2440587.5 - 7`;

/** Gives every day that everyone has ended its MVP, once. 1.56 (owner's wish): from 8:00 the next morning it isn't waited any longer. */
async function settleMvps(env: Env, now = Date.now()) {
  // The newest day that's past its deadline.
  let over = isoDay(now);
  while (mvpDeadline(over) > now) over = isoDay(Date.parse(over) - DAY);
  await env.DB.prepare(
    `INSERT OR IGNORE INTO mvps (date, player_id, minutes, games)
     SELECT date, player_id, minutes, games FROM (
       SELECT d.*, ROW_NUMBER() OVER (PARTITION BY d.date ORDER BY ${BEST}) AS place FROM days d JOIN players p ON p.id = d.player_id
       WHERE p.hidden = 0 AND d.date >= ?1 AND d.date > COALESCE((SELECT MAX(date) FROM mvps), '')
         AND (d.date <= ?3 OR d.date NOT IN (
           SELECT t.date FROM (SELECT DISTINCT date FROM days WHERE date >= ?1) t JOIN players p LEFT JOIN open_days o ON o.player_id = p.id WHERE ${WAITS('t.date', '?2')}
         ))
     ) WHERE place = 1`,
  )
    .bind(LB_MVP_FROM, now, over)
    .run();
}

/** Every player's total of a week (SQL; ?1 = Monday, ?2 = Sunday). */
const WEEKS = `SELECT d.player_id, SUM(d.minutes) AS minutes, SUM(d.games) AS games, COUNT(*) AS days FROM days d
  WHERE d.date BETWEEN ?1 AND ?2 AND (d.minutes > 0 OR d.games > 0) GROUP BY d.player_id`;

/**
 * 1.57 (owner's wish): gives every week its MVP, once: when everyone has ended its Sunday, at the latest at that day's
 * deadline (8:00 on Monday).
 */
async function settleWeeks(env: Env, now = Date.now()) {
  const newest = (await env.DB.prepare('SELECT MAX(week) AS week FROM week_mvps').first())?.week;
  for (let week = newest ? lbAddDays(newest, 7) : LB_WEEK_FROM; ; week = lbAddDays(week, 7)) {
    const sunday = lbAddDays(week, 6);
    // Nowhere is it that Sunday yet.
    if (sunday > isoDay(now + DAY)) return;
    if (mvpDeadline(sunday) > now && (await env.DB.prepare(`SELECT 1 AS yes FROM players p LEFT JOIN open_days o ON o.player_id = p.id WHERE ${WAITS('?1', '?2')} LIMIT 1`).bind(sunday, now).first())) return;
    await env.DB.prepare(
      `INSERT OR IGNORE INTO week_mvps (week, player_id, minutes, games, days)
       SELECT ?1, d.player_id, d.minutes, d.games, d.days FROM (${WEEKS}) d JOIN players p ON p.id = d.player_id WHERE p.hidden = 0 ORDER BY ${BEST} LIMIT 1`,
    )
      .bind(week, sunday)
      .run();
  }
}

/** The player's own date: the day before while it's still open after midnight, or already tomorrow far in the east. */
function ownDate(body: any, now: number) {
  const asked = typeof body.date === 'string' && /^\d{4}-\d\d-\d\d$/.test(body.date) ? body.date : '';
  return asked >= isoDay(now - 2 * DAY) && asked <= isoDay(now + DAY) ? asked : isoDay(now);
}

/** 1.57 (owner's wish): the strongest week so far, the MVP of the week before, and the weeks you won. */
export async function week(id: string, body: any, env: Env, now = Date.now()): Promise<LbWeek> {
  const monday = lbWeek(ownDate(body, now));
  await settleWeeks(env, now);
  const { results } = await env.DB.prepare(
    `SELECT p.name, p.level, p.id = ?3 AS me, COALESCE(d.minutes, 0) AS minutes, COALESCE(d.games, 0) AS games, COALESCE(d.days, 0) AS days, ${CROWNS('p.id')}, ${TITLE('p.id')}
     FROM players p LEFT JOIN (${WEEKS}) d ON d.player_id = p.id
     WHERE (p.hidden = 0 AND d.player_id IS NOT NULL) OR p.id = ?3 ORDER BY ${BEST} LIMIT 500`,
  )
    .bind(monday, lbAddDays(monday, 6), id)
    .all();
  const before = lbAddDays(monday, -7);
  const given = await env.DB.prepare('SELECT p.name, p.id = ?1 AS me, m.minutes, m.games, m.days, p.hidden FROM week_mvps m JOIN players p ON p.id = m.player_id WHERE m.week = ?2').bind(id, before).first();
  const last =
    given ??
    (before >= LB_WEEK_FROM
      ? await env.DB.prepare(`SELECT p.name, p.id = ?3 AS me, d.minutes, d.games, d.days, p.hidden FROM (${WEEKS}) d JOIN players p ON p.id = d.player_id WHERE p.hidden = 0 ORDER BY ${BEST} LIMIT 1`)
          .bind(before, lbAddDays(before, 6), id)
          .first()
      : null);
  const { results: won } = await env.DB.prepare('SELECT week AS date, minutes, games FROM week_mvps WHERE player_id = ? ORDER BY week DESC LIMIT 30').bind(id).all();
  // Your own days of the weeks you won.
  const { results: mine } = won.length ? await env.DB.prepare('SELECT date, minutes, games FROM days WHERE player_id = ? AND date >= ?').bind(id, won[won.length - 1].date).all() : { results: [] };
  const points = new Map(mine.map((d) => [d.date, lbPoints(d)]));
  return {
    date: monday,
    rows: results.map((r: any) => ({ ...withTitle(r), me: !!r.me, points: lbPoints(r) })),
    ...(last && !last.hidden ? { last: { date: before, name: last.name, me: !!last.me, minutes: last.minutes, games: last.games, days: last.days, points: lbPoints(last), final: !!given } } : {}),
    won: won.map((w) => ({ ...w, points: lbPoints(w), perDay: [0, 1, 2, 3, 4, 5, 6].map((i) => points.get(lbAddDays(w.date, i)) ?? 0) })),
    total: results.find((r) => r.me)?.weeks ?? 0,
  };
}

/** 1.50 (owner's wish): who has the best day so far, the MVP of the day before, and the days you won. */
export async function today(id: string, body: any, env: Env, now = Date.now()): Promise<LbToday> {
  const date = ownDate(body, now);
  await settleMvps(env, now);
  const { results } = await env.DB.prepare(
    `SELECT p.name, p.level, p.id = ?1 AS me, COALESCE(d.minutes, 0) AS minutes, COALESCE(d.games, 0) AS games, ${CROWNS('p.id')}, ${TITLE('p.id')}
     FROM players p LEFT JOIN days d ON d.player_id = p.id AND d.date = ?2
     WHERE (p.hidden = 0 AND d.date IS NOT NULL) OR p.id = ?1 ORDER BY ${BEST} LIMIT 500`,
  )
    .bind(id, date)
    .all();
  const before = isoDay(Date.parse(date) - DAY);
  const given = await env.DB.prepare('SELECT p.name, p.id = ?1 AS me, m.minutes, m.games, p.hidden FROM mvps m JOIN players p ON p.id = m.player_id WHERE m.date = ?2').bind(id, before).first();
  const last =
    given ??
    (before >= LB_MVP_FROM
      ? await env.DB.prepare(`SELECT p.name, p.id = ?1 AS me, d.minutes, d.games, p.hidden FROM days d JOIN players p ON p.id = d.player_id WHERE d.date = ?2 AND p.hidden = 0 ORDER BY ${BEST} LIMIT 1`)
          .bind(id, before)
          .first()
      : null);
  // Who still has to end that day.
  const { results: waiting } =
    given || !last
      ? { results: [] }
      : await env.DB.prepare(`SELECT p.name, p.id = ?1 AS me FROM players p LEFT JOIN open_days o ON o.player_id = p.id WHERE ${WAITS('?2', '?3')} ORDER BY me DESC, p.updated_at DESC LIMIT 50`)
          .bind(id, before, now)
          .all();
  const { results: won } = await env.DB.prepare('SELECT date, minutes, games FROM mvps WHERE player_id = ? ORDER BY date DESC LIMIT 30').bind(id).all();
  return {
    date,
    rows: results.map((r: any) => ({ ...withTitle(r), me: !!r.me, points: lbPoints(r) })),
    ...(last && !last.hidden ? { last: { date: before, name: last.name, me: !!last.me, minutes: last.minutes, games: last.games, points: lbPoints(last), final: !!given, ...(given ? {} : { waiting: waiting.map((w) => ({ name: w.name, me: !!w.me })) }) } } : {}),
    won: won.map((w) => ({ ...w, points: lbPoints(w) })),
    total: results.find((r) => r.me)?.mvps ?? 0,
  };
}

async function board(id: string, body: any, env: Env) {
  const all = body.scope === 'all';
  const s = all ? '' : 's_';
  const today = isoDay(Date.now());
  const now = currentSeason(seasonCalendar(), today);
  const season = now?.number ?? 0;
  const { results } = await env.DB.prepare(
    `SELECT id, name, level, season = ?3 AS current, s_minutes, s_games, ${s}minutes / 60 AS hours, ${s}games AS games, ${s}wins AS wins, ${s}losses AS losses, id = ?1 AS me, ${CROWNS('players.id')}, ${TITLE('players.id')} FROM players
     WHERE (hidden = 0 OR id = ?1) AND (?2 OR season = ?3) AND (${s}minutes > 0 OR ${s}games > 0 OR id = ?1)
     ORDER BY id = ?1 DESC, ${s}minutes DESC, name LIMIT 500`,
  )
    .bind(id, all ? 1 : 0, season)
    .all();
  const { results: recent } = await env.DB.prepare(
    'SELECT d.player_id AS id, d.date, d.minutes, d.games FROM json_each(?1) j CROSS JOIN days d ON d.player_id = j.value AND d.date >= ?2',
  )
    .bind(JSON.stringify(results.map((r) => r.id)), isoDay(Date.now() - 6 * DAY))
    .all();
  const days = new Map<string, any[]>();
  for (const d of recent) days.set(d.id, [...(days.get(d.id) ?? []), d]);
  return {
    // Wins and losses are for apps older than 1.45.
    rows: results.map(({ id: player, current, s_minutes, s_games, ...r }: any) => ({
      ...withTitle(r),
      me: !!r.me,
      ...dayAverages(days.get(player) ?? [], { minutes: current ? s_minutes : 0, games: current ? s_games : 0, start: now?.start }, today),
    })),
  };
}

/** A ranked title that can exist, or null. */
function cleanTitle(raw: any): LbTitle | null {
  const { level, season } = raw ?? {};
  return Number.isInteger(level) && level >= 7 && level <= 10 && Number.isInteger(season) && season >= 1 && season <= 999 ? { level, season } : null;
}

/** A shared profile as it's stored: only a small real picture, a title that exists and short names. */
export function cleanProfile(raw: any) {
  const pic = raw?.picture;
  const picture = typeof pic === 'string' && pic.length <= LB_PICTURE_MAX && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(pic) ? pic : null;
  const title = cleanTitle(raw?.title);
  const list: unknown[] = Array.isArray(raw?.activities) ? raw.activities : [];
  const activities = list
    .slice(0, LB_ACTIVITIES)
    .map((a: any) => ({ name: cleanName(a?.name, 60), minutes: whole(a?.minutes, 10_000_000) }))
    .filter((a) => a.name && a.minutes);
  return { picture, title, activities };
}

async function saveProfile(id: string, body: any, env: Env) {
  if (body.off) {
    await env.DB.batch(['profiles', 'board_titles', 'accounts', 'games'].map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE player_id = ?`).bind(id)));
    return { ok: true };
  }
  if (!(await env.DB.prepare('SELECT 1 AS ok FROM players WHERE id = ?').bind(id).first())) throw new Refuse('NOT_JOINED');
  const p = cleanProfile(body);
  const onBoard = cleanTitle(body.boardTitle);
  const accounts = cleanAccounts(body.accounts, LB_ACCOUNTS);
  const list = JSON.stringify(accounts);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO profiles (player_id, picture, title, activities) VALUES (?, ?, ?, ?) ON CONFLICT (player_id) DO UPDATE SET picture = excluded.picture, title = excluded.title, activities = excluded.activities').bind(
      id,
      p.picture,
      p.title && JSON.stringify(p.title),
      JSON.stringify(p.activities),
    ),
    onBoard
      ? env.DB.prepare('INSERT INTO board_titles (player_id, title) VALUES (?, ?) ON CONFLICT (player_id) DO UPDATE SET title = excluded.title').bind(id, JSON.stringify(onBoard))
      : env.DB.prepare('DELETE FROM board_titles WHERE player_id = ?').bind(id),
    env.DB.prepare('DELETE FROM accounts WHERE player_id = ?1 AND account NOT IN (SELECT value FROM json_each(?2))').bind(id, list),
    // An account belongs to one player: whoever connected it first keeps it until they take it off.
    env.DB.prepare('INSERT OR IGNORE INTO accounts (account, player_id) SELECT value, ?1 FROM json_each(?2) WHERE true').bind(id, list),
    env.DB.prepare('INSERT OR IGNORE INTO tags (player_id, tag) VALUES (?, ?)').bind(id, randomKey()),
  ]);
  const mine = await env.DB.prepare('SELECT COUNT(*) AS n FROM accounts WHERE player_id = ?').bind(id).first();
  return { ok: true, taken: accounts.length - mine.n };
}

/** Hashed Rocket League account ids (SHA-256, base64url), without doubles. */
export const cleanAccounts = (raw: unknown, max: number): string[] =>
  Array.isArray(raw) ? [...new Set(raw.filter((a): a is string => typeof a === 'string' && /^[\w-]{43}$/.test(a)))].slice(0, max) : [];

/** Which of these accounts belong to other players here. What was asked isn't kept. */
async function recognize(id: string, body: any, env: Env) {
  const { results } = await env.DB.prepare(
    `SELECT a.account, t.tag AS id, p.name FROM json_each(?1) j CROSS JOIN accounts a ON a.account = j.value
     JOIN players p ON p.id = a.player_id JOIN tags t ON t.player_id = p.id WHERE p.hidden = 0 AND p.id <> ?2`,
  )
    .bind(JSON.stringify(cleanAccounts(body.accounts, LB_ASK)), id)
    .all();
  return { players: results };
}

/** 1.53: scrambled ids of games and accounts in them (the first 22 characters of a SHA-256 in base64url). */
const isCode = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{22}$/.test(v);
const codes = (raw: unknown): string[] => (Array.isArray(raw) ? [...new Set(raw.filter(isCode))].slice(0, LB_GAME_ASK) : []);

/** Games as they're stored: [game, account, team (0 / 1), without teammates]. */
export function cleanGames(raw: unknown): [string, string | null, number | null, number][] {
  if (!Array.isArray(raw)) return [];
  const out = new Map<string, [string, string | null, number | null, number]>();
  for (const g of raw.slice(0, LB_GAME_ASK)) {
    if (!Array.isArray(g) || !isCode(g[0])) continue;
    out.set(g[0], [g[0], isCode(g[1]) ? g[1] : null, g[2] === 0 || g[2] === 1 ? g[2] : null, g[3] ? 1 : 0]);
  }
  return [...out.values()];
}

/** The games in your journal, only while you show your profile. A game sent again replaces what it had. */
async function saveGames(id: string, body: any, env: Env) {
  if (!(await env.DB.prepare('SELECT 1 AS ok FROM profiles WHERE player_id = ?').bind(id).first())) throw new Refuse('NOT_SHARED');
  const list = cleanGames(body.games);
  const have = list.length ? (await env.DB.prepare('SELECT COUNT(*) AS n FROM games WHERE player_id = ?').bind(id).first()).n : 0;
  if (have + list.length > MAX_GAMES) throw new Refuse('TOO_MANY');
  const v = (i: number) => `json_extract(value, '$[${i}]')`;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM games WHERE player_id = ?1 AND game IN (SELECT value FROM json_each(?2))').bind(id, JSON.stringify(codes(body.gone))),
    env.DB.prepare(
      `INSERT INTO games (game, player_id, account, team, solo) SELECT ${v(0)}, ?1, ${v(1)}, ${v(2)}, ${v(3)} FROM json_each(?2) WHERE true
       ON CONFLICT (game, player_id) DO UPDATE SET account = excluded.account, team = excluded.team, solo = excluded.solo`,
    ).bind(id, JSON.stringify(list)),
  ]);
  return { ok: true };
}

/** Which players here logged these games too. Only for games you logged yourself. */
async function sharedGames(id: string, body: any, env: Env) {
  const { results } = await env.DB.prepare(
    `SELECT g.game, t.tag AS id, g.account, g.team, g.solo FROM json_each(?1) j
     CROSS JOIN games mine ON mine.game = j.value AND mine.player_id = ?2
     CROSS JOIN games g ON g.game = mine.game AND g.player_id <> ?2
     JOIN players p ON p.id = g.player_id JOIN tags t ON t.player_id = p.id WHERE p.hidden = 0`,
  )
    .bind(JSON.stringify(codes(body.games)), id)
    .all();
  return { games: results };
}

/** A player's profile, found by the name on the board. Whole hours only, like the board. */
async function player(id: string, body: any, env: Env) {
  const r = await env.DB.prepare(
    `SELECT p.*, f.player_id AS shared, f.picture, f.title, f.activities, (SELECT tag FROM tags WHERE player_id = p.id AND EXISTS (SELECT 1 FROM accounts WHERE player_id = p.id)) AS tag, ${CROWNS('p.id')} FROM players p LEFT JOIN profiles f ON f.player_id = p.id WHERE p.name_key = ?1 AND (p.hidden = 0 OR p.id = ?2)`,
  )
    .bind(nameKey(cleanName(body.name)), id)
    .first();
  if (!r) throw new Refuse('NO_PLAYER', 404);
  const now = (currentSeason(seasonCalendar(), isoDay(Date.now()))?.number ?? 0) === r.season;
  const hours = (m: number) => Math.floor(m / 60);
  return {
    name: r.name,
    level: r.level,
    me: r.id === id,
    joined: r.joined_at.slice(0, 10),
    season: now ? { hours: hours(r.s_minutes), games: r.s_games, wins: r.s_wins, losses: r.s_losses } : { hours: 0, games: 0, wins: 0, losses: 0 },
    all: { hours: hours(r.minutes), games: r.games, wins: r.wins, losses: r.losses },
    mvps: r.mvps,
    weeks: r.weeks,
    shared: !!r.shared,
    ...(r.tag ? { tag: r.tag } : {}),
    ...(r.picture ? { picture: r.picture } : {}),
    ...(r.title ? { title: JSON.parse(r.title) } : {}),
    activities: (JSON.parse(r.activities ?? '[]') as { name: string; minutes: number }[]).map((a) => ({ name: a.name, hours: hours(a.minutes) })),
  };
}

/** Deletes everything about the player. */
async function leave(id: string, env: Env) {
  await env.DB.batch(['days WHERE player_id', 'profiles WHERE player_id', 'board_titles WHERE player_id', 'accounts WHERE player_id', 'games WHERE player_id', 'tags WHERE player_id', 'mvps WHERE player_id', 'week_mvps WHERE player_id', 'open_days WHERE player_id', 'players WHERE id', 'sessions WHERE discord_id', 'logins WHERE discord_id'].map((t) => env.DB.prepare(`DELETE FROM ${t} = ?`).bind(id)));
  return { ok: true };
}

async function handle(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  if (req.method === 'GET') {
    if (url.pathname === '/login') return login(url, env);
    if (url.pathname === '/callback') return callback(url, env);
    if (url.pathname === '/') return json({ ok: true, app: 'RL Journal NewPath leaderboard' });
  }
  if (req.method !== 'POST') throw new Refuse('NOT_FOUND', 404);
  const raw = await req.text();
  if (raw.length > MAX_BODY) throw new Refuse('TOO_BIG', 413);
  let body: any;
  try {
    body = JSON.parse(raw || '{}');
  } catch {
    body = null;
  }
  if (!body || typeof body !== 'object') throw new Refuse('BAD_BODY');
  if (url.pathname === '/token') return json(await token(body, env));

  const key = /^Bearer ([\w-]{43})$/.exec(req.headers.get('authorization') ?? '')?.[1];
  const keyHash = key && (await sha256(key));
  const who = keyHash ? await env.DB.prepare('SELECT discord_id FROM sessions WHERE key_hash = ?').bind(keyHash).first() : null;
  if (!who) throw new Refuse('SIGNED_OUT', 401);
  const id: string = who.discord_id;
  switch (url.pathname) {
    case '/join':
      return json(await join(id, body, env));
    case '/send':
      return json(await send(id, body, env));
    case '/board':
      return json(await board(id, body, env));
    case '/week':
      return json(await week(id, body, env));
    case '/today':
      return json(await today(id, body, env));
    case '/player':
      return json(await player(id, body, env));
    case '/recognize':
      return json(await recognize(id, body, env));
    case '/games':
      return json(await saveGames(id, body, env));
    case '/shared-games':
      return json(await sharedGames(id, body, env));
    case '/profile':
      return json(await saveProfile(id, body, env));
    case '/leave':
      return json(await leave(id, env));
    case '/signout':
      await env.DB.prepare('DELETE FROM sessions WHERE key_hash = ?').bind(keyHash).run();
      return json({ ok: true });
  }
  throw new Refuse('NOT_FOUND', 404);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    try {
      return await handle(req, env);
    } catch (e) {
      if (e instanceof Refuse) return json({ error: e.message }, e.status);
      console.error(String(e));
      return json({ error: 'SERVER' }, 500);
    }
  },
};

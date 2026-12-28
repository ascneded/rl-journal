// Rocket League writes its own log (Documents/My Games/Rocket League/TAGame/Logs, kept for about a week). It names every
// online match with the same match id the Stats API gives, so it tells for sure which games the journal misses (1.55).
// Only the few lines below are looked at, only on this PC, and nothing is ever written there.
import { promises as fs, existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { LogGame } from '../shared/games';
import { steamLibraries } from './rlInstallLinux';

const iso = (t: number) => new Date(t).toISOString();

export interface ParsedLog {
  games: LogGame[];
  /** The log stops in the middle of a match (it may still be going on). */
  open?: LogGame;
  from?: string;
}

/** The matches in one log file. */
export function parseRlLog(text: string): ParsedLog {
  const lines = text.split('\n');
  // Lines only have the seconds since the game started. Some also have the time: in UTC when a search starts, in local time
  // when a map is loaded. The nearest one before a line gives its time.
  const marks: { s: number; t: number; utc: boolean }[] = [];
  const at = (line: string) => {
    const m = /^\[(\d+\.\d+)\]/.exec(line);
    return m ? Number(m[1]) : null;
  };
  for (const l of lines) {
    let m: RegExpExecArray | null;
    if (l.includes('StartMatchmaking at ') && (m = /StartMatchmaking at (\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)/.exec(l))) {
      const s = at(l);
      const t = Date.parse(`${m[1]}T${m[2]}Z`);
      if (s !== null && Number.isFinite(t)) marks.push({ s, t, utc: true });
    } else if (l.includes('up for play') && (m = /up for play \(\d+\) at (\d{4})\.(\d\d)\.(\d\d)-(\d\d)\.(\d\d)\.(\d\d)/.exec(l))) {
      const s = at(l);
      const t = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
      if (s !== null && Number.isFinite(t)) marks.push({ s, t, utc: false });
    }
  }
  if (!marks.length) return { games: [] };
  // The game's idea of local time can differ from this PC's (Proton): the UTC times put it right.
  const utc = marks.find((m) => m.utc);
  if (utc) {
    const near = marks.filter((m) => !m.utc).sort((a, b) => Math.abs(a.s - utc.s) - Math.abs(b.s - utc.s))[0];
    const quarter = 15 * 60_000;
    const off = near ? Math.round((near.t - near.s * 1000 - (utc.t - utc.s * 1000)) / quarter) * quarter : 0;
    if (off) for (const m of marks) if (!m.utc) m.t -= off;
  }
  const time = (s: number) => {
    let best = marks[0];
    for (const m of marks) {
      if (m.s > s) break;
      best = m;
    }
    return best.t + (s - best.s) * 1000;
  };

  const games: LogGame[] = [];
  const byId = new Map<string, LogGame>();
  let current: LogGame | null = null;
  let playlistId: number | undefined;
  let player: string | undefined;
  let online = false;
  let arena: string | undefined;
  let last = marks[0].s;
  for (const l of lines) {
    const s = at(l);
    if (s === null) continue;
    last = s;
    let m: RegExpExecArray | null;
    if (l.includes('StartJoin Reservation')) {
      if ((m = /ServerName="[^"]*",Playlist=(-?\d+)/.exec(l))) playlistId = Number(m[1]);
    } else if (l.includes('LoadMap: ')) {
      // A map on a server ("1.2.3.4:9028/Stadium_P?…") is an online match; a saved replay is a local map with the same match id.
      m = /LoadMap: [^\s?/]+:\d+\/([^?\s]+)/.exec(l);
      online = !!m;
      arena = m?.[1];
      if (current && !current.endedAt) current.leftAt = iso(time(s));
      current = null;
    } else if (l.includes('MatchGUID: ')) {
      if (!online || !(m = /MatchGUID: ([0-9A-Fa-f]{32})/.exec(l))) continue;
      const guid = m[1].toUpperCase();
      if (/^0+$/.test(guid)) continue;
      let g = byId.get(guid);
      if (!g) {
        g = { guid, playlistId, startedAt: iso(time(s)) };
        byId.set(guid, g);
        games.push(g);
      }
      // Back in it (or the next match in a lobby, which is named before its map is loaded).
      delete g.leftAt;
      if (arena) g.arena = arena;
      current = g;
    } else if (l.includes('Current player match score')) {
      m = /match score = (\d+), UniqueId=\(([^)]+)\), with total match time = ([\d.]+)/.exec(l);
      if (!m) continue;
      player = m[2];
      if (current) {
        current.player = player;
        current.points = Number(m[1]);
        current.seconds = Math.round(Number(m[3]));
      }
    } else if (l.includes('Match Ended')) {
      if (current && !current.endedAt) current.endedAt = iso(time(s));
    }
  }
  // Games left early don't say who played; the account stays the same until the game is started again.
  for (const [i, g] of games.entries()) g.player ??= games.slice(0, i).reverse().find((x) => x.player)?.player ?? games.slice(i).find((x) => x.player)?.player ?? player;
  const open = current && !current.endedAt ? current : undefined;
  if (open) open.leftAt = iso(time(last));
  return { games, ...(open ? { open } : {}), from: iso(time(0)) };
}

const LOGS = ['My Games', 'Rocket League', 'TAGame', 'Logs'];

const subfolders = (dir: string) => {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() || d.isSymbolicLink())
      .map((d) => path.join(dir, d.name));
  } catch {
    return [];
  }
};

const readJson = (file: string) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

/** Linux: the Wine / Proton folders Rocket League may run in (each has a drive_c, or a pfx folder with one). */
export function winePrefixes(home: string, installDir = ''): string[] {
  const out = new Set<string>();
  const add = (p: unknown) => typeof p === 'string' && p && out.add(p.replace(/^~(?=\/)/, home));
  // The install is inside a prefix (Epic's launcher in Lutris / Bottles), or in a Steam library.
  const c = installDir.indexOf('/drive_c/');
  if (c > 0) add(installDir.slice(0, c));
  const lib = /^(.*\/steamapps)\/common\//.exec(installDir);
  if (lib) add(path.join(lib[1], 'compatdata', '252950'));
  // Heroic: a prefix for each game (its settings say which), by default in ~/Games/Heroic/Prefixes.
  const bases = [path.join(home, 'Games/Heroic/Prefixes'), path.join(home, 'Games/Heroic/Prefixes/default'), path.join(home, 'Games')];
  for (const heroic of [path.join(home, '.config/heroic'), path.join(home, '.var/app/com.heroicgameslauncher.hgl/config/heroic')]) {
    let files: string[] = [];
    try {
      files = readdirSync(path.join(heroic, 'GamesConfig')).filter((f) => f.endsWith('.json'));
    } catch {
      /* no Heroic here */
    }
    for (const f of files) for (const v of Object.values<any>(readJson(path.join(heroic, 'GamesConfig', f)) ?? {})) add(v?.winePrefix);
    const d = readJson(path.join(heroic, 'config.json'))?.defaultSettings;
    add(d?.winePrefix);
    if (typeof d?.defaultWinePrefix === 'string') bases.push(d.defaultWinePrefix, path.join(d.defaultWinePrefix, 'default'));
  }
  bases.push(path.join(home, '.local/share/bottles/bottles'), path.join(home, '.var/app/com.usebottles.bottles/data/bottles/bottles'));
  for (const l of steamLibraries(home)) out.add(path.join(l, 'steamapps', 'compatdata', '252950'));
  add(path.join(home, '.wine'));
  for (const b of bases) for (const p of subfolders(b)) out.add(p);
  return [...out];
}

/** Linux, while the game runs: the prefix it was started with (only that is read from its environment). */
function runningPrefixes(): string[] {
  const out: string[] = [];
  for (const pid of subfolders('/proc')) {
    if (!/\/\d+$/.test(pid)) continue;
    try {
      if (!/RocketLeague\.exe/i.test(readFileSync(path.join(pid, 'cmdline'), 'latin1'))) continue;
      for (const v of readFileSync(path.join(pid, 'environ'), 'latin1').split('\0')) {
        const m = /^(?:WINEPREFIX|STEAM_COMPAT_DATA_PATH)=(.+)$/.exec(v);
        if (m) out.push(m[1]);
      }
    } catch {
      /* gone, or not ours */
    }
  }
  return out;
}

export interface LogPlace {
  platform?: NodeJS.Platform;
  home?: string;
  /** Windows: the Documents folder (it can be in OneDrive). */
  documents?: string;
  installDir?: string;
}

/** The folders with Rocket League's log. */
export function rlLogDirs(p: LogPlace = {}): string[] {
  // Test profiles only read a pretend one, never the real game's.
  if (process.env.RLJ_RL_LOGS) return [process.env.RLJ_RL_LOGS].filter((d) => existsSync(d));
  if (process.env.RLJ_USER_DATA && !process.env.RLJ_FIND_INSTALL) return [];
  const home = p.home ?? os.homedir();
  const docs: string[] = [];
  if ((p.platform ?? process.platform) === 'linux') {
    for (const prefix of [...winePrefixes(home, p.installDir), ...runningPrefixes()]) {
      for (const root of [path.join(prefix, 'pfx'), prefix]) {
        for (const user of subfolders(path.join(root, 'drive_c', 'users'))) docs.push(path.join(user, 'Documents'), path.join(user, 'My Documents'));
      }
    }
  } else docs.push(p.documents ?? '', path.join(home, 'Documents'), path.join(home, 'OneDrive', 'Documents'));
  const out = new Map<string, string>();
  for (const d of docs) {
    const dir = d && path.join(d, ...LOGS);
    if (!dir || !existsSync(dir)) continue;
    try {
      out.set(realpathSync(dir), dir);
    } catch {
      /* not readable */
    }
  }
  return [...out.values()];
}

const KEEP_DAYS = 30;
/** A log that wasn't written to for this long: the game is closed, so a match it stops in was left. */
const IDLE_MS = 5 * 60_000;

/** Reads the logs; files that didn't change since the last time aren't read again. */
export class RlLogReader {
  private files = new Map<string, { stamp: string; log: ParsedLog }>();

  async read(dirs: string[], running: boolean, now = Date.now()): Promise<{ games: LogGame[]; from?: string; files: number }> {
    const all: { log: ParsedLog; idle: boolean }[] = [];
    const seen = new Set<string>();
    for (const dir of dirs) {
      const names = await fs.readdir(dir).catch(() => [] as string[]);
      for (const name of names) {
        if (!/^Launch.*\.log$/i.test(name)) continue;
        const file = path.join(dir, name);
        try {
          const st = await fs.stat(file);
          if (now - st.mtimeMs > KEEP_DAYS * 86_400_000) continue;
          const stamp = `${st.size}|${st.mtimeMs}`;
          let known = this.files.get(file);
          if (known?.stamp !== stamp) {
            known = { stamp, log: parseRlLog(await fs.readFile(file, 'latin1')) };
            this.files.set(file, known);
          }
          seen.add(file);
          // Only Launch.log is still being written; the others are from earlier starts of the game.
          all.push({ log: known.log, idle: /backup/i.test(name) || (!running && now - st.mtimeMs > IDLE_MS) });
        } catch {
          /* being replaced right now: next time */
        }
      }
    }
    for (const f of this.files.keys()) if (!seen.has(f)) this.files.delete(f);
    const games = new Map<string, LogGame>();
    let from: string | undefined;
    for (const { log, idle } of all) {
      if (log.from && (!from || log.from < from)) from = log.from;
      for (const g of log.games) {
        if (g === log.open && !idle) continue; // may still be going on
        const before = games.get(g.guid);
        // In two logs: the game was restarted during the match. What it says about the end counts.
        if (!before || (!before.endedAt && (g.endedAt || g.startedAt > before.startedAt))) games.set(g.guid, before ? { ...g, startedAt: before.startedAt < g.startedAt ? before.startedAt : g.startedAt } : g);
      }
      // Still in it after a restart of the game: not over yet.
      if (log.open && !idle) games.delete(log.open.guid);
    }
    return { games: [...games.values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt)), from, files: all.length };
  }
}

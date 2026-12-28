// 1.55: every finished game is written down (userData/games.jsonl) before the app window is told about it, and stays "open"
// there until the window says the journal with it is saved. So a crash, a restart or a window that didn't listen can't lose one.
import { appendFileSync, promises as fs, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { AppNotification, LiveMatchResult, MatchRecord } from '../shared/model';
import { gameKey, type GameHint, type GamesLookup, type LogGame } from '../shared/games';

const KEEP_DAYS = 60;
/** How far apart the times of the same game can be in two places. */
const SAME_MS = 2 * 60_000;

export class GameRecords {
  private games = new Map<string, LiveMatchResult>();
  /** What became of each: 'open' until the journal confirmed it. */
  private state = new Map<string, 'open' | 'logged' | 'no'>();

  constructor(
    private file: string,
    private onError: (message: string) => void = () => undefined,
    now = Date.now(),
  ) {
    let text = '';
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      return; // none yet
    }
    let lines = 0;
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      lines++;
      try {
        const x = JSON.parse(line);
        if (typeof x.done === 'string') this.state.set(x.done, x.as === 'no' ? 'no' : 'logged');
        else if (x.game?.guid && typeof x.game.endedAt === 'string') this.keep(x.game);
      } catch {
        /* a line cut off by a crash */
      }
    }
    for (const [k, g] of this.games) {
      if (now - Date.parse(g.endedAt) < KEEP_DAYS * 86_400_000) continue;
      this.games.delete(k);
    }
    for (const k of this.state.keys()) if (!this.games.has(k)) this.state.delete(k);
    // Write it again without what's old, once there's a lot of it.
    if (lines > this.games.size * 2 + 50) this.rewrite();
  }

  private keep(g: LiveMatchResult) {
    const k = gameKey(g);
    this.games.set(k, g);
    this.state.set(k, 'open');
  }

  private write(line: unknown) {
    try {
      appendFileSync(this.file, `${JSON.stringify(line)}\n`, 'utf8');
    } catch (err) {
      this.onError(String((err as Error)?.message ?? err));
    }
  }

  private rewrite() {
    const out: string[] = [];
    for (const [k, g] of this.games) {
      out.push(JSON.stringify({ game: g }));
      const as = this.state.get(k);
      if (as !== 'open') out.push(JSON.stringify({ done: k, as }));
    }
    try {
      writeFileSync(`${this.file}.tmp`, out.length ? `${out.join('\n')}\n` : '', 'utf8');
      renameSync(`${this.file}.tmp`, this.file);
    } catch (err) {
      this.onError(String((err as Error)?.message ?? err));
    }
  }

  add(g: LiveMatchResult) {
    if (!g.guid) return;
    this.keep(g);
    this.write({ game: g });
  }

  /** The journal has it (or it doesn't count: 'no'), and that's saved. */
  done(key: string, as: 'logged' | 'no') {
    if (this.state.get(key) !== 'open') return;
    this.state.set(key, as);
    this.write({ done: key, as });
  }

  /** Games the app saw and rightly didn't log (watched, cancelled, an account that isn't logged). */
  notMine(): Set<string> {
    return new Set([...this.games].filter(([k]) => this.state.get(k) === 'no').map(([, g]) => g.guid!.toUpperCase()));
  }

  private those(state: 'open' | 'logged') {
    return [...this.games].filter(([k]) => this.state.get(k) === state).map(([, g]) => g);
  }

  /** Games the journal never confirmed. */
  waiting(): LiveMatchResult[] {
    return this.those('open');
  }

  /** Games that were in the journal: they still have to be (unless they were deleted). */
  logged(): LogGame[] {
    return this.those('logged').map((g) => ({
      guid: g.guid!.toUpperCase(),
      ...(g.playlistId !== undefined ? { playlistId: g.playlistId } : {}),
      ...(g.arena ? { arena: g.arena } : {}),
      startedAt: new Date(Date.parse(g.endedAt) - 5 * 60_000).toISOString(),
      ...(g.leftEarly ? { leftAt: g.endedAt } : { endedAt: g.endedAt }),
      ...(g.localPlayer?.primaryId ? { player: g.localPlayer.primaryId } : {}),
    }));
  }

  find(guids: Set<string>): LiveMatchResult[] {
    return [...this.games.values()].filter((g) => guids.has(g.guid!.toUpperCase()));
  }
}

/** The "match finished" lines main.log has had since 1.7: the final score, but not which team the player was on. */
export function hintsFromLog(text: string): GameHint[] {
  const out: GameHint[] = [];
  for (const l of text.split('\n')) {
    const i = l.indexOf(' match finished {');
    if (i < 0) continue;
    try {
      const d = JSON.parse(l.slice(i + 16));
      const score = /^(\d+)-(\d+)$/.exec(d.score ?? '');
      if (d.notStarted || d.spectated || !d.online) continue;
      out.push({
        at: l.slice(0, l.indexOf(' ')),
        ...(typeof d.playlist === 'number' ? { playlistId: d.playlist } : {}),
        ...(score && !d.leftEarly ? { scores: [Number(score[1]), Number(score[2])] as [number, number] } : {}),
        ...(d.overtime ? { overtime: true } : {}),
      });
    } catch {
      /* not one of ours */
    }
  }
  return out;
}

/** The "… game logged" notices: they say who won, also for a game that's not in the journal any more. */
export function hintsFromNotices(list: AppNotification[]): GameHint[] {
  const out: GameHint[] = [];
  for (const n of list) {
    if (n?.kind !== 'sync' || typeof n.at !== 'string' || typeof n.body !== 'string') continue;
    const m = /^(Win|Loss|Forfeit \(loss\))(?: (\d+)–(\d+))?/.exec(n.body);
    if (!m) continue;
    out.push({
      at: n.at,
      result: m[1] === 'Win' ? 'win' : 'loss',
      ...(m[2] !== undefined ? { mine: Number(m[2]), theirs: Number(m[3]) } : {}),
    });
  }
  return out;
}

const near = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) < SAME_MS;

/** Everything there is about these games: what the app saw, the journal's backups and main.log. */
export async function lookUpGames(records: GameRecords, userData: string, wanted: { guid: string; at: string }[]): Promise<GamesLookup> {
  const guids = new Set(wanted.map((w) => w.guid.toUpperCase()));
  const saved = new Map<string, MatchRecord>();
  const hints: GameHint[] = [];
  for (const f of ['main.old.log', 'main.log']) hints.push(...hintsFromLog(await fs.readFile(path.join(userData, 'logs', f), 'utf8').catch(() => '')));
  const dir = path.join(userData, 'backups');
  for (const f of (await fs.readdir(dir).catch(() => [] as string[])).sort()) {
    if (!f.endsWith('.json')) continue;
    try {
      const j = JSON.parse(await fs.readFile(path.join(dir, f), 'utf8'));
      for (const m of j.matches ?? []) if (m?.guid && guids.has(String(m.guid).toUpperCase())) saved.set(gameKey(m), m);
      hints.push(...hintsFromNotices(j.notifications ?? []));
    } catch {
      /* not a journal */
    }
  }
  return {
    full: records.find(guids),
    saved: [...saved.values()],
    hints: hints.filter((h) => wanted.some((w) => near(w.at, h.at))),
  };
}

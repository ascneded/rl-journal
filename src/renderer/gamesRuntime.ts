// 1.55: makes sure no game stays missing. At the start, every few minutes while Rocket League is open and when it's closed,
// the journal is compared with Rocket League's own log and with the games the app saw itself.
import type { AppNotification } from '../shared/model';
import { overAt } from '../shared/games';
import { addMissing, askWhoWon, compareGames, describeMissing, gamesAfter, logWaiting, markDoubts, type MissingGame } from './lib/missing';
import { formatDate } from './lib/dates';
import { notify } from './lib/sync';
import { saveNow, useStore, type GamesReport } from './store';

const CHECK_MS = 5 * 60_000;

let running: Promise<GamesReport | null> | null = null;
let say: (n: AppNotification | undefined) => void = () => undefined;

/** "Dec 26 and Dec 27", or how many when there are more. */
const dayList = (days: string[]) => (days.length > 3 ? `${days.length} days` : days.sort().map((d) => formatDate(d)).join(' and '));

const games = (n: number) => `${n} game${n === 1 ? '' : 's'}`;

async function check(): Promise<GamesReport | null> {
  const store = () => useStore.getState();
  if (!store().data.settings.liveGameEnabled) {
    useStore.setState({ games: null });
    return null;
  }
  const found = await window.rlj.gamesCheck();
  const now = new Date();

  // Games the app saw end, but the journal never got (a crash or a restart in between).
  let added = 0;
  if (found.open.length) {
    let out: ReturnType<typeof logWaiting> = [];
    store().mutate((d) => void (out = logWaiting(d, found)));
    added += out.filter((o) => o.outcome === 'logged').length;
    found.games = gamesAfter(found, out);
    if (await saveNow()) for (const o of out) window.rlj.gameDone(o.key, o.outcome);
  }

  // Every missing game is added, also the ones from before this version (as far as the log goes back). Only after a backup was
  // restored, the games from before that are offered instead: maybe that's why it was restored.
  const since = store().data.settings.gamesSince ?? '';
  const state = compareGames(store().data, found.games, now.getTime());
  let missing: MissingGame[] = [];
  const days = new Set<string>();
  if (state.missing.length) {
    const look = await window.rlj.gamesLookup(state.missing.map((g) => ({ guid: g.guid, at: overAt(g) })));
    missing = markDoubts(store().data, state.missing.map((g) => describeMissing(store().data, g, look)));
    const own = missing.filter((m) => m.at > since && !m.doubt);
    if (own.length) {
      store().mutate((d) => {
        for (const m of own) {
          if (!addMissing(d, m)) continue;
          added++;
          days.add(m.date);
        }
      });
      await saveNow();
      const have = new Set(store().data.matches.map((m) => m.guid?.toUpperCase()));
      missing = missing.filter((m) => !have.has(m.guid));
    }
  }
  if (added || missing.length) window.rlj.gamesLog('games compared', { played: state.total, added, missing: missing.length });

  const newest = missing.reduce((a, m) => (m.at > a ? m.at : a), '');
  const tell = newest > (store().data.settings.gamesTold ?? '');
  if (added || tell) {
    const notes: AppNotification[] = [];
    store().mutate((d) => {
      if (added) {
        const open = d.matches.filter((m) => askWhoWon(d, m)).length;
        notes.push(
          notify(d, {
            kind: 'sync',
            title: `${games(added)} that ${added === 1 ? "wasn't" : "weren't"} in your journal ${added === 1 ? 'was' : 'were'} added`,
            body: `Rocket League's own log still had ${added === 1 ? 'it' : 'them'}.${days.size ? ` Added to ${dayList([...days])}.` : ''}${open ? ` Click to say who won ${open === 1 ? 'the one' : `the ${open}`} without a result.` : ''}`,
            page: 'games',
          }),
        );
      }
      if (tell) {
        d.settings.gamesTold = newest;
        notes.push(
          notify(d, {
            kind: 'info',
            title: `${games(missing.length)} you played ${missing.length === 1 ? "isn't" : "aren't"} in your journal`,
            body: `Click to see ${missing.length === 1 ? 'it and choose whether to add it' : 'them and choose which to add'}.`,
            page: 'games',
          }),
        );
      }
    });
    notes.forEach(say);
  }
  const report: GamesReport = { found: found.found, from: found.from, total: state.total, logged: state.total - missing.length, missing, checkedAt: now.toISOString() };
  useStore.setState({ games: report });
  return report;
}

/** Compare now (or wait for the comparison that's running). */
export function checkGames(): Promise<GamesReport | null> {
  running ??= check()
    .catch((err) => {
      window.rlj.gamesLog('games check failed', String((err as Error)?.message ?? err));
      return null;
    })
    .finally(() => (running = null));
  return running;
}

export function startGamesCheck(announce: (n: AppNotification | undefined) => void) {
  say = announce;
  setTimeout(() => void checkGames(), 5000);
  let connected = 0;
  useStore.subscribe((s, prev) => {
    if (s.liveStatus.state !== prev.liveStatus.state && prev.liveStatus.state === 'connected') setTimeout(() => void checkGames(), 10_000);
    if (s.data.settings.liveGameEnabled !== prev.data.settings.liveGameEnabled) setTimeout(() => void checkGames(), 0);
  });
  setInterval(() => {
    if (useStore.getState().liveStatus.state === 'connected') connected = Date.now();
    // A while longer after the game was closed: the last game is only looked at once it's surely over.
    if (Date.now() - connected < 3 * CHECK_MS) void checkGames();
  }, CHECK_MS);
}

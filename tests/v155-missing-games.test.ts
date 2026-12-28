// 1.55: no game stays missing.
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, utimesSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { MatchTracker } from '../src/main/matchTracker';
import { GameRecords, hintsFromLog, hintsFromNotices, lookUpGames } from '../src/main/gameRecords';
import { parseRlLog, RlLogReader, rlLogDirs, winePrefixes } from '../src/main/rlLog';
import { gameKey, type GamesLookup, type LogGame } from '../src/shared/games';
import type { AppData, LiveMatchResult } from '../src/shared/model';
import { addToDay, createDefaultData, createSeason, dayOfGame, deleteMatch, normalizeData, setMatchResult } from '../src/renderer/lib/journal';
import { addMissing, bringBack, compareGames, describeMissing, gamesAfter, keepRemovedGames, logWaiting, markDoubts } from '../src/renderer/lib/missing';
import { applyLiveMatch } from '../src/renderer/lib/sync';

const tmp = mkdtempSync(path.join(os.tmpdir(), 'rlj-v155-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const id = (n: number) => n.toString(16).toUpperCase().padStart(32, 'A');
const ME = 'Epic|me|0';

// ---------------------------------------------------------------- the live connection

const state = (guid: string, seconds: number, blue: number, orange: number, game: object = {}) => ({
  MatchGuid: guid,
  Players: [
    { Name: 'Me', PrimaryId: ME, TeamNum: 0, Score: 100, Goals: blue, Touches: 9 },
    { Name: 'Opp', PrimaryId: 'Epic|opp|0', TeamNum: 1, Score: 50, Goals: orange, Touches: 7 },
  ],
  Game: {
    PlaylistId: 11,
    TimeSeconds: seconds,
    Teams: [{ TeamNum: 0, Score: blue, Name: 'Blue' }, { TeamNum: 1, Score: orange, Name: 'Orange' }],
    bHasTarget: true,
    Target: { Name: 'Me', TeamNum: 0 },
    ...game,
  },
});
const play = (t: MatchTracker, guid: string, from: number, to: number, blue = 0, orange = 0) => {
  for (let s = from; s >= to; s--) t.handle('UpdateState', state(guid, s, blue, orange));
};
const goal = (t: MatchTracker, guid: string, seconds: number, blue: number, orange: number) => {
  t.handle('GoalScored', { MatchGuid: guid, Scorer: { TeamNum: 0 } });
  t.handle('GoalReplayStart', { MatchGuid: guid });
  t.handle('UpdateState', state(guid, seconds, blue, orange, { bReplay: true, Target: { Name: 'Opp', TeamNum: 1 } }));
  t.handle('GoalReplayEnd', { MatchGuid: guid });
};

describe('matches the app joins late', () => {
  it('counts one it connected to after the kickoff, before the first goal', () => {
    const t = new MatchTracker();
    play(t, id(1), 280, 250);
    goal(t, id(1), 250, 1, 0);
    t.handle('RoundStarted', { MatchGuid: id(1) });
    play(t, id(1), 249, 240, 1, 0);
    const r = t.handle('MatchEnded', { MatchGuid: id(1), WinnerTeamNum: 0 });
    expect(r).toMatchObject({ guid: id(1), winnerTeamNum: 0, leftEarly: false, localPlayer: { name: 'Me' } });
  });

  it('counts one it connected to in the middle of a goal replay', () => {
    const t = new MatchTracker();
    t.handle('UpdateState', state(id(2), 200, 1, 0, { bReplay: true }));
    t.handle('RoundStarted', { MatchGuid: id(2) });
    play(t, id(2), 200, 190, 1, 0);
    expect(t.handle('MatchEnded', { MatchGuid: id(2), WinnerTeamNum: 1 })).toMatchObject({ winnerTeamNum: 1 });
  });

  it('counts one that was left before the next kickoff', () => {
    const t = new MatchTracker();
    play(t, id(3), 200, 150, 0, 2);
    expect(t.handle('MatchDestroyed', {})).toMatchObject({ guid: id(3), leftEarly: true });
  });

  it('still never counts a saved replay', () => {
    const t = new MatchTracker();
    // With every state marked as a replay, also when kickoffs and touches in it are reported.
    for (let s = 300; s > 250; s--) t.handle('UpdateState', state(id(4), s, 0, 0, { bReplay: true }));
    t.handle('RoundStarted', { MatchGuid: id(4) });
    t.handle('BallHit', { MatchGuid: id(4) });
    for (let s = 250; s > 200; s--) t.handle('UpdateState', state(id(4), s, 1, 0, { bReplay: true }));
    expect(t.handle('MatchEnded', { MatchGuid: id(4), WinnerTeamNum: 0 })).toBeNull();
    const u = new MatchTracker();
    u.handle('ReplayCreated', { MatchGuid: id(5) });
    play(u, id(5), 300, 200);
    expect(u.handle('MatchEnded', { MatchGuid: id(5), WinnerTeamNum: 0 })).toBeNull();
  });

  it('keeps a match whose end it never saw, without a result', () => {
    const out: LiveMatchResult[] = [];
    const t = new MatchTracker({ onMatchFinished: (r) => out.push(r) });
    play(t, id(6), 300, 100, 2, 1);
    // The connection was gone at the end; the next thing it hears is another match.
    play(t, id(7), 300, 290);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ guid: id(6), cut: true, leftEarly: false });
    expect(out[0].winnerTeamNum).toBeUndefined();
    const d = journal();
    applyLiveMatch(d, { ...out[0], endedAt: at(20) });
    expect(d.matches[0]).toMatchObject({ result: 'unknown', cut: true });
    expect(d.matches[0].teamScore).toBeUndefined();
    // Its real end still counts, in its place.
    applyLiveMatch(d, { ...out[0], cut: undefined, winnerTeamNum: 0, endedAt: at(21) });
    expect(d.matches).toHaveLength(1);
    expect(d.matches[0]).toMatchObject({ result: 'win', teamScore: 2 });
    expect(d.seasons[0].days[0].entries).toMatchObject([{ amount: 1, wins: 1, losses: 0 }]);
  });

  it('says again that a match is on after the connection was lost', () => {
    const said: unknown[] = [];
    const t = new MatchTracker({ onMatchState: (on, playlist) => said.push([on, playlist]) });
    play(t, id(8), 300, 299);
    said.length = 0;
    t.reconnected();
    play(t, id(8), 298, 297);
    expect(said).toEqual([[true, 11]]);
  });
});

// ---------------------------------------------------------------- Rocket League's own log

const two = (n: number) => String(n).padStart(2, '0');
/** A log like the game writes it. Times are seconds since 18:00 UTC on December 27. */
class FakeLog {
  lines = ['Log: Log file open, 27/12/2026 20:00:00', '[0000.10] Init: Version: 1'];
  start = Date.UTC(2026, 11, 27, 18);
  constructor(private localOffsetHours = -new Date(Date.UTC(2026, 11, 27, 18)).getTimezoneOffset() / 60) {}
  line(s: number, text: string) {
    this.lines.push(`[${s.toFixed(2).padStart(7, '0')}] ${text}`);
    return this;
  }
  search(s: number, playlist: number) {
    const d = new Date(this.start + s * 1000).toISOString();
    return this.line(s, `Matchmaking: StartMatchmaking at ${d.slice(0, 10)} ${d.slice(11, 19)} in EU1 for playlists ${playlist} on game server `);
  }
  map(s: number, where: string) {
    const d = new Date(this.start + s * 1000 + this.localOffsetHours * 3600_000);
    this.line(s, `Log: LoadMap: ${where}?Name=Someone?game=TAGame.GameInfo_Soccar_TA`);
    return this.line(s + 1, `Log: Bringing World x up for play (0) at ${d.getUTCFullYear()}.${two(d.getUTCMonth() + 1)}.${two(d.getUTCDate())}-${two(d.getUTCHours())}.${two(d.getUTCMinutes())}.${two(d.getUTCSeconds() + 1)}`);
  }
  join(s: number, playlist: number, guid: string) {
    this.line(s, `JoinGame: StartJoin Reservation=((ServerName="EU1-abc",Playlist=${playlist},Region="EU",ReservationID="1",DSRToken="t")) JoinSettings=((PlaylistId=${playlist}))`);
    this.map(s + 5, '1.2.3.4:9028/Stadium_P');
    return this.line(s + 10, `ScriptLog: MatchGUID: ${guid}`);
  }
  end(s: number, points = 300, player = ME, seconds = 240) {
    this.line(s, `XPProgression: GFxHUD_TA.HandleGameStateChanged Current player match score = ${points}, UniqueId=(${player}), with total match time = ${seconds}.2192 seconds, with total net time = 1seconds`);
    return this.line(s, 'ScriptLog: Match Ended - [Reservation: , MatchID: ]');
  }
  menu(s: number) {
    return this.map(s, 'cs_hw_p');
  }
  text() {
    return this.lines.join('\r\n');
  }
}
const at = (minutes: number) => new Date(Date.UTC(2026, 11, 27, 18, minutes)).toISOString();

describe("Rocket League's log", () => {
  it('gives every online match with its id, mode, time, account and points', () => {
    const log = new FakeLog().search(60, 11).join(70, 11, id(1)).end(400, 244).menu(402).search(420, 11).join(430, 11, id(2)).menu(700).search(720, 10).join(730, 10, id(3)).end(1000, 90).menu(1002);
    const { games, open } = parseRlLog(log.text());
    expect(open).toBeUndefined();
    expect(games).toEqual([
      { guid: id(1), playlistId: 11, arena: 'Stadium_P', startedAt: at(0).replace('00:00.000', '01:20.000'), endedAt: at(0).replace('00:00.000', '06:40.000'), player: ME, points: 244, seconds: 240 },
      // Left before the end.
      expect.objectContaining({ guid: id(2), playlistId: 11, leftAt: at(0).replace('00:00.000', '11:40.000'), player: ME }),
      expect.objectContaining({ guid: id(3), playlistId: 10, points: 90 }),
    ]);
    expect(games[1].endedAt).toBeUndefined();
  });

  it('leaves out Free Play, saved replays and a match that is still on', () => {
    const log = new FakeLog().search(60, 11).join(70, 11, id(1)).end(400).menu(402);
    // A saved replay has the id of its match too (someone else's here), but it's a map on this PC.
    log.map(500, 'Stadium_P').line(505, `ScriptLog: MatchGUID: ${id(9)}`).line(506, `ScriptLog: MatchGUID: ${id(9)}`).menu(600);
    log.search(620, 11).join(630, 11, id(2));
    const r = parseRlLog(log.text());
    expect(r.games.map((g) => g.guid)).toEqual([id(1), id(2)]);
    expect(r.open?.guid).toBe(id(2));
  });

  it('follows private matches in one lobby, which are named before their map is loaded', () => {
    const log = new FakeLog().search(1, 11).join(70, 6, id(1)).end(400);
    log.line(420, `ScriptLog: MatchGUID: ${id(2)}`).map(423, '1.2.3.4:9028/Park_P').line(426, `ScriptLog: MatchGUID: ${id(2)}`).end(800).menu(810);
    expect(parseRlLog(log.text()).games).toEqual([expect.objectContaining({ guid: id(1), playlistId: 6 }), expect.objectContaining({ guid: id(2), playlistId: 6, arena: 'Park_P', endedAt: expect.any(String) })]);
  });

  it('gets the time right when the game has another time zone', () => {
    const here = -new Date(Date.UTC(2026, 11, 27, 18)).getTimezoneOffset() / 60;
    const log = new FakeLog(here - 3).search(60, 11).join(70, 11, id(1)).end(400).menu(402);
    expect(parseRlLog(log.text()).games[0].endedAt).toBe(new Date(Date.UTC(2026, 11, 27, 18, 6, 40)).toISOString());
  });

  it('reads the current log and the older ones, and waits for a match that may still be on', async () => {
    const dir = path.join(tmp, 'logs');
    mkdirSync(dir, { recursive: true });
    const old = path.join(dir, 'Launch-backup-2026.12.27-21.00.00.log');
    writeFileSync(old, new FakeLog().search(60, 11).join(70, 11, id(1)).end(400).menu(402).search(420, 11).join(430, 11, id(2)).text());
    const cur = path.join(dir, 'Launch.log');
    writeFileSync(cur, new FakeLog().search(2000, 11).join(2010, 11, id(3)).text());
    writeFileSync(path.join(dir, 'other.log'), 'x');
    const reader = new RlLogReader();
    const now = Date.now();
    // The game was closed in match 2: that one was left. Match 3 is still going on.
    expect((await reader.read([dir], true, now)).games.map((g) => [g.guid, !!g.endedAt])).toEqual([[id(1), true], [id(2), false]]);
    appendFileSync(cur, `\r\n${new FakeLog().end(2300).menu(2302).lines.slice(2).join('\r\n')}`);
    expect((await reader.read([dir], true, now)).games.at(-1)).toMatchObject({ guid: id(3), endedAt: expect.any(String) });
    // Without an end, but the game has been closed for a while.
    writeFileSync(cur, new FakeLog().search(2000, 11).join(2010, 11, id(3)).text());
    utimesSync(cur, new Date(now - 3600_000), new Date(now - 3600_000));
    expect((await reader.read([dir], false, now)).games.at(-1)).toMatchObject({ guid: id(3), leftAt: expect.any(String) });
  });

  it('is found on Linux through Heroic, Steam and other Wine folders', () => {
    const home = path.join(tmp, 'home');
    const logs = (prefix: string, user = 'steamuser') => {
      const d = path.join(prefix, 'drive_c', 'users', user, 'Documents', 'My Games', 'Rocket League', 'TAGame', 'Logs');
      mkdirSync(d, { recursive: true });
      return d;
    };
    const heroic = path.join(home, '.config/heroic');
    mkdirSync(path.join(heroic, 'GamesConfig'), { recursive: true });
    const own = path.join(tmp, 'ssd', 'rl-prefix');
    writeFileSync(path.join(heroic, 'GamesConfig', 'Sugar.json'), JSON.stringify({ Sugar: { winePrefix: own }, version: 'v0' }));
    const want = [
      logs(path.join(own, 'pfx')),
      logs(path.join(home, 'Games/Heroic/Prefixes/default/Rocket League/pfx')),
      logs(path.join(home, '.local/share/Steam/steamapps/compatdata/252950/pfx')),
      logs(path.join(home, 'Games/epic'), 'me'),
    ];
    const keep = process.env.RLJ_USER_DATA;
    delete process.env.RLJ_USER_DATA;
    const got = rlLogDirs({ platform: 'linux', home });
    if (keep !== undefined) process.env.RLJ_USER_DATA = keep;
    expect(got.map((d) => path.normalize(d)).sort()).toEqual(want.map((d) => path.normalize(d)).sort());
    expect(winePrefixes('/h', '/h/Games/lutris-rl/drive_c/Program Files/Epic Games/rocketleague')).toContain('/h/Games/lutris-rl');
  });

  it('is never read by a test profile', () => {
    const keep = process.env.RLJ_USER_DATA;
    process.env.RLJ_USER_DATA = tmp;
    expect(rlLogDirs()).toEqual([]);
    if (keep === undefined) delete process.env.RLJ_USER_DATA;
    else process.env.RLJ_USER_DATA = keep;
  });
});

// ---------------------------------------------------------------- the journal

const live = (n: number, minutes: number, over: Partial<LiveMatchResult> = {}): LiveMatchResult => ({
  guid: id(n),
  endedAt: at(minutes),
  playlistId: 11,
  winnerTeamNum: 0,
  leftEarly: false,
  overtime: false,
  teams: [{ teamNum: 0, score: 3 }, { teamNum: 1, score: 1 }],
  players: [{ name: 'Me', primaryId: ME, teamNum: 0, score: 400, goals: 2, assists: 1, saves: 1, shots: 4, demos: 0, touches: 20 }],
  localPlayer: { name: 'Me', primaryId: ME, teamNum: 0 },
  ...over,
});
const fromLog = (n: number, minutes: number, over: Partial<LogGame> = {}): LogGame => ({ guid: id(n), playlistId: 11, startedAt: at(minutes - 6), endedAt: at(minutes), player: ME, points: 200, seconds: 300, ...over });
const nothing: GamesLookup = { full: [], saved: [], hints: [] };
const LATER = Date.parse(at(600));

function journal(): AppData {
  const d = normalizeData(createDefaultData());
  createSeason(d, 25, '2026-12-27');
  d.settings.openDay = '2026-12-27';
  d.accounts.push({ id: 'main', label: 'Main', platform: 'epic', inGameNames: ['Me'], primaryIds: [ME], liveGame: true, color: '#fff', createdAt: at(0) });
  return d;
}
const entries = (d: AppData) => d.seasons[0].days[0].entries;

describe('comparing', () => {
  let d: AppData;
  beforeEach(() => {
    d = journal();
    applyLiveMatch(d, live(1, 10));
  });

  it('finds the games the journal misses, by their id', () => {
    const r = compareGames(d, [fromLog(1, 10), fromLog(2, 20), fromLog(3, 30)], LATER);
    expect([r.total, r.logged, r.missing.map((g) => g.guid)]).toEqual([3, 1, [id(2), id(3)]]);
  });

  it('leaves out what the app would not log', () => {
    const off = { ...d.accounts[0], id: 'x', primaryIds: ['Epic|other|0'], inGameNames: ['Other'], liveGame: false };
    d.accounts.push(off);
    const games = [
      fromLog(2, 20, { playlistId: 9 }),
      fromLog(3, 21, { player: 'Epic|other|0' }),
      fromLog(4, 22, { seconds: 0 }), // cancelled before kickoff
      fromLog(5, 23, { startedAt: at(23).replace(':00.000', ':01.000'), endedAt: undefined, leftAt: at(23).replace(':00.000', ':40.000') }), // left while it was loading
      fromLog(6, -60 * 24 * 3), // before the season
      fromLog(7, 599), // just ended: it's being logged
    ];
    expect(compareGames(d, games, LATER)).toMatchObject({ missing: [], total: 0 });
    d.settings.ignorePrivateMatches = true;
    expect(compareGames(d, [fromLog(8, 20, { playlistId: 6 })], LATER).missing).toEqual([]);
    d.settings.ignorePrivateMatches = false;
    expect(compareGames(d, [fromLog(8, 20, { playlistId: 6 })], LATER).missing).toHaveLength(1);
  });

  it('never brings back by itself what the user deleted or left out', () => {
    const before = structuredClone(d);
    deleteMatch(d, d.matches[0].id);
    expect(keepRemovedGames(before, d)).toBe(1);
    d.gamesLeftOut = [id(2)];
    expect(compareGames(d, [fromLog(1, 10), fromLog(2, 20)], LATER).missing).toEqual([]);
    expect(logWaiting(d, { found: true, games: [], open: [live(1, 10)] })).toMatchObject([{ outcome: 'known' }]);
    expect(d.matches).toEqual([]);
  });

  it('adds a missing game to its day with the result the app still knows', () => {
    const g = fromLog(2, 20);
    const look = { ...nothing, hints: [{ at: at(20), playlistId: 11, scores: [1, 4] as [number, number] }, { at: at(20), result: 'loss' as const, mine: 1, theirs: 4 }] };
    const m = describeMissing(d, g, look);
    expect(m).toMatchObject({ result: 'loss', mine: 1, theirs: 4, date: '2026-12-27', accountId: 'main', mode: 'Ranked 2s' });
    expect(addMissing(d, m)).toBe(true);
    expect(addMissing(d, m)).toBe(false);
    expect(d.matches[1]).toMatchObject({ guid: id(2), result: 'loss', teamScore: 1, opponentScore: 4, fromLog: true, accountId: 'main' });
    expect(d.matches[1].me).toBeUndefined();
    expect(entries(d)).toMatchObject([{ amount: 2, wins: 1, losses: 1 }]);
    expect(d.accounts).toHaveLength(1);
    expect(d.notifications).toHaveLength(1); // only the first game's own
  });

  it('asks who won when only the score is known', () => {
    const m = describeMissing(d, fromLog(2, 20), { ...nothing, hints: [{ at: at(20), playlistId: 11, scores: [3, 4] }] });
    expect(m).toMatchObject({ result: 'unknown', score: [4, 3] });
    const lost = structuredClone(d);
    addMissing(lost, { ...m, result: 'loss' });
    expect(lost.matches[1]).toMatchObject({ result: 'loss', teamScore: 3, opponentScore: 4 });
    addMissing(d, m);
    expect(d.matches[1]).toMatchObject({ result: 'unknown' });
    expect(entries(d)[0]).toMatchObject({ amount: 2, wins: 1, losses: 0 });
    setMatchResult(d, d.matches[1].id, 'win');
    expect(entries(d)[0]).toMatchObject({ amount: 2, wins: 2, losses: 0 });
    expect(setMatchResult(d, d.matches[1].id, 'loss')).toBe(false);
  });

  it('counts a game that was left as a loss', () => {
    const m = describeMissing(d, fromLog(2, 20, { endedAt: undefined, leftAt: at(20) }), nothing);
    addMissing(d, m);
    expect(d.matches[1]).toMatchObject({ result: 'loss', leftEarly: true });
  });

  it('uses everything the app saw, and puts games in the order they were played', () => {
    applyLiveMatch(d, live(3, 30));
    const m = describeMissing(d, fromLog(2, 20), { ...nothing, full: [live(2, 20, { winnerTeamNum: 1 })] });
    addMissing(d, m);
    expect(d.matches.map((x) => x.guid)).toEqual([id(1), id(2), id(3)]);
    expect(d.matches[1]).toMatchObject({ result: 'loss', me: { goals: 2 } });
    expect(d.settings.openDay).toBe('2026-12-27');
  });

  it('logs a game whose result only reached the disk before a crash', () => {
    const out = logWaiting(d, { found: false, games: [], open: [live(1, 10), live(2, 20), live(3, 30, { notStarted: true })] });
    expect(out.map((o) => o.outcome)).toEqual(['known', 'logged', 'not logged']);
    expect(entries(d)).toMatchObject([{ amount: 2, wins: 2 }]);
    expect(d.notifications).toHaveLength(1);
  });
});

describe('a game that rightly was not logged', () => {
  it('is not added from the log either', () => {
    const d = journal();
    const check = { found: true, games: [fromLog(1, 10), fromLog(2, 20)], open: [live(1, 10, { spectated: true }), live(2, 20), live(3, 30)] };
    const done = logWaiting(d, check);
    expect(done.map((o) => o.outcome)).toEqual(['not logged', 'logged', 'logged']);
    const after = compareGames(d, gamesAfter(check, done), LATER);
    expect(after).toEqual({ total: 2, logged: 2, missing: [] });
    // Also when it's only found again later, with everything the app saw of it.
    const m = describeMissing(d, fromLog(1, 10), { ...nothing, full: [live(1, 10, { spectated: true })] });
    expect(addMissing(d, m)).toBe(false);
    expect(d.matches).toHaveLength(2);
  });

  it('waits for a season when there is none for its day', () => {
    const d = journal();
    d.seasons = [];
    const check = { found: false, games: [], open: [live(1, 10)] };
    expect(logWaiting(d, check)[0].outcome).toBe('no season');
    expect(compareGames(d, [fromLog(1, 10)], LATER).missing).toEqual([]);
    createSeason(d, 26, '2026-12-27');
    expect(compareGames(d, [fromLog(1, 10)], LATER).missing).toHaveLength(1);
  });
});

describe('games that may be there already', () => {
  const all = (d: AppData, games: LogGame[], look = nothing) => markDoubts(d, compareGames(d, games, LATER).missing.map((g) => describeMissing(d, g, look)));

  it('asks for as many as were added by hand that day', () => {
    const d = journal();
    applyLiveMatch(d, live(1, 10));
    // The user noticed two were missing and typed them in; three are.
    addToDay(d.seasons[0].days[0], { activityId: 'act-2s', measure: 'amount', amount: 2, wins: 1, losses: 1 });
    const look = { ...nothing, hints: [{ at: at(20), result: 'win' as const, mine: 2, theirs: 0 }] };
    const found = all(d, [fromLog(1, 10), fromLog(2, 20), fromLog(3, 30), fromLog(4, 40), fromLog(5, 50, { playlistId: 10 })], look);
    expect(found.map((m) => [m.guid, m.doubt, m.hand])).toEqual([[id(2), undefined, undefined], [id(3), 'hand', 2], [id(4), 'hand', 2], [id(5), undefined, undefined]]);
  });

  it('asks for games on an account the journal does not know', () => {
    const d = journal();
    const other = fromLog(2, 20, { player: 'Epic|brother|0' });
    expect(all(d, [other])[0].doubt).toBe('account');
    // Said yes: the account gets its name when it's seen in a game.
    addMissing(d, all(d, [other])[0]);
    expect(d.accounts[1]).toMatchObject({ label: 'My account', primaryIds: ['Epic|brother|0'] });
    applyLiveMatch(d, live(3, 30, { localPlayer: { name: 'Bro', primaryId: 'Epic|brother|0', teamNum: 0 } }));
    expect(d.accounts).toHaveLength(2);
    expect(d.accounts[1].label).toBe('Bro');
    d.accounts = [];
    expect(all(d, [fromLog(4, 40)])[0].doubt).toBeUndefined();
  });
});

describe('older games', () => {
  it('go to a season that was completed since', () => {
    const d = journal();
    d.seasons[0].status = 'closed' as any;
    const next = createSeason(d, 26, '2026-12-28');
    const [g] = compareGames(d, [fromLog(1, 10)], LATER).missing;
    expect(addMissing(d, describeMissing(d, g, nothing))).toBe(true);
    expect(d.matches[0].seasonId).toBe(d.seasons[0].id);
    expect(next.days.every((x) => !x.entries.length)).toBe(true);
    expect(entries(d)).toMatchObject([{ amount: 1 }]);
  });

  it('get their score when the user says who won', () => {
    const d = journal();
    addMissing(d, describeMissing(d, fromLog(1, 10), { ...nothing, hints: [{ at: at(10), scores: [1, 5] }] }));
    expect(d.matches[0]).toMatchObject({ result: 'unknown', finalScore: [5, 1] });
    setMatchResult(d, d.matches[0].id, 'loss');
    expect(d.matches[0]).toMatchObject({ result: 'loss', teamScore: 1, opponentScore: 5 });
    expect(d.matches[0].finalScore).toBeUndefined();
  });
});

describe('deleted games', () => {
  it('are kept and come back exactly as they were', () => {
    const d = journal();
    for (const n of [1, 2, 3]) applyLiveMatch(d, live(n, n * 10));
    d.matches[1].note = 'good one';
    const before = structuredClone(d);
    // Deleting an entry takes its games with it.
    entries(d).length = 0;
    d.matches = [];
    keepRemovedGames(before, d);
    expect(d.removedGames).toHaveLength(3);
    const again = normalizeData(JSON.parse(JSON.stringify({ ...d, removedGames: d.removedGames!.map((r) => ({ ...r, at: new Date().toISOString() })) })));
    for (const r of [...again.removedGames!]) expect(bringBack(again, r.match)).toBe(true);
    expect(again.removedGames).toBeUndefined();
    expect(again.matches.map((m) => [m.guid, m.note, m.me?.goals])).toEqual([[id(1), undefined, 2], [id(2), 'good one', 2], [id(3), undefined, 2]]);
    expect(entries(again)).toMatchObject([{ amount: 3, wins: 3, losses: 0 }]);
    expect(again.matches.every((m) => m.entryId === entries(again)[0].id)).toBe(true);
  });

  it('are not the ones that moved or got their stats later', () => {
    const d = journal();
    applyLiveMatch(d, live(1, 10, { cut: true, winnerTeamNum: undefined }));
    const before = structuredClone(d);
    applyLiveMatch(d, live(1, 11));
    expect(keepRemovedGames(before, d)).toBe(0);
    expect(d.removedGames).toBeUndefined();
  });
});

describe('the day of a game', () => {
  const local = (day: number, h: number) => new Date(2026, 11, day, h, 30).toISOString();
  it('is the day that was open then', () => {
    const d = journal();
    d.settings.openDay = '2026-12-30';
    // 1:30 at night, between two games of the 27th.
    for (const [n, day, h] of [[1, 28, 0], [2, 28, 2]]) {
      applyLiveMatch(d, live(n, 0, { endedAt: local(day, h) }), { late: true });
      Object.assign(d.matches.at(-1)!, { date: '2026-12-27' });
    }
    expect(dayOfGame(d, local(28, 1))).toBe('2026-12-27');
    expect(dayOfGame(d, local(29, 1))).toBe('2026-12-28');
    expect(dayOfGame(d, local(29, 12))).toBe('2026-12-29');
    d.settings.dayEndTime = '03:00';
    expect(dayOfGame(d, local(30, 4))).toBe('2026-12-30');
    d.settings.endDayManually = false;
    expect(dayOfGame(d, local(29, 1))).toBe('2026-12-29');
  });
});

describe('the record of finished games', () => {
  const file = path.join(tmp, 'games.jsonl');
  it('keeps a game until the journal has it, also over a crash', () => {
    const a = new GameRecords(file, undefined, LATER);
    a.add(live(1, 10));
    a.add(live(2, 20));
    a.add(live(3, 30, { spectated: true }));
    a.done(gameKey(live(1, 10)), 'logged');
    a.done(gameKey(live(3, 30)), 'no');
    appendFileSync(file, '{"game":{"guid":"half'); // cut off by a crash
    const b = new GameRecords(file, undefined, LATER);
    expect(b.waiting().map((g) => g.guid)).toEqual([id(2)]);
    expect(b.logged()).toMatchObject([{ guid: id(1), playlistId: 11, endedAt: at(10), player: ME }]);
    expect(b.find(new Set([id(2)]))[0].players).toHaveLength(1);
    // A journal from an older backup: the game it had is missing again.
    expect(compareGames(journal(), b.logged(), LATER).missing).toHaveLength(1);
  });

  it('forgets games after two months and stays small', () => {
    const a = new GameRecords(path.join(tmp, 'big.jsonl'), undefined, LATER);
    for (let i = 0; i < 200; i++) {
      a.add(live(100 + (i % 20), 10));
      a.done(gameKey(live(100 + (i % 20), 10)), 'logged');
    }
    const b = new GameRecords(path.join(tmp, 'big.jsonl'), undefined, LATER);
    expect(b.logged()).toHaveLength(20);
    expect(readFileSync(path.join(tmp, 'big.jsonl'), 'utf8').trim().split('\n')).toHaveLength(40);
    expect(new GameRecords(path.join(tmp, 'big.jsonl'), undefined, LATER + 61 * 86_400_000).logged()).toEqual([]);
  });

  it('finds what else is known in main.log and the backups', async () => {
    const dir = path.join(tmp, 'user');
    mkdirSync(path.join(dir, 'logs'), { recursive: true });
    mkdirSync(path.join(dir, 'backups'), { recursive: true });
    writeFileSync(
      path.join(dir, 'logs', 'main.log'),
      [
        `${at(20)} [1] match finished {"playlist":11,"online":true,"score":"4-3","winner":0,"overtime":true,"players":4,"local":true}`,
        `${at(30)} [1] match finished {"playlist":11,"online":true,"score":"0-3","leftEarly":true,"players":4,"local":true}`,
        `${at(31)} [1] match finished {"playlist":6,"online":true,"score":"0-0","notStarted":true,"players":0,"local":false}`,
        `${at(32)} [1] something else`,
      ].join('\n'),
    );
    expect(hintsFromLog(readFileSync(path.join(dir, 'logs', 'main.log'), 'utf8'))).toHaveLength(2);
    const notice = (minutes: number, body: string) => ({ id: 'n', at: at(minutes), read: false, kind: 'sync' as const, title: 'Ranked 2s game logged', body });
    expect(hintsFromNotices([notice(1, 'Win 4–1 · Main → Season 25, Day 14'), notice(2, 'Forfeit (loss) · Main'), notice(3, 'Score 2–2')])).toEqual([
      { at: at(1), result: 'win', mine: 4, theirs: 1 },
      { at: at(2), result: 'loss' },
    ]);
    const j = journal();
    applyLiveMatch(j, live(5, 50));
    writeFileSync(path.join(dir, 'backups', 'journal-2026-12-27.json'), JSON.stringify({ ...j, notifications: [notice(20, 'Loss 3–4 · Main')] }));
    writeFileSync(path.join(dir, 'backups', 'journal-2026-12-28.json'), '{broken');
    const look = await lookUpGames(new GameRecords(path.join(tmp, 'none')), dir, [{ guid: id(2), at: at(20) }, { guid: id(5), at: at(50) }]);
    expect(look.saved.map((m) => m.guid)).toEqual([id(5)]);
    const d = journal();
    expect(describeMissing(d, fromLog(2, 20), look)).toMatchObject({ result: 'loss', mine: 3, theirs: 4, overtime: true });
    expect(addMissing(d, describeMissing(d, fromLog(5, 50), look))).toBe(true);
    expect(d.matches[0]).toMatchObject({ guid: id(5), result: 'win', me: { goals: 2 } });
  });
});

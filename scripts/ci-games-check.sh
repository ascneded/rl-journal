#!/usr/bin/env bash
# CI (run inside a desktop session: X11 or XWayland): no game stays missing (1.55), with Rocket League installed through Heroic.
# - The first start after the update adds the games the journal doesn't have, from Rocket League's own log inside the game's
#   Heroic prefix. One that may be there already (a game was added by hand that day) is only offered.
# - A match the app only connects to after the kickoff is logged (it used to be taken for a saved replay at the first goal).
# - The app is killed: a game that ended meanwhile and one that was seen but not saved yet are added by themselves.
# Usage: ci-games-check.sh <AppImage> <folder for screenshots>
#   (on Windows, to try it by hand: ci-games-check.sh <electron.exe> <folder>, from the project folder after a build)
set -u
shots="$2"
here="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$shots"
work="$(mktemp -d)"
port=9389 live=49197
game="$work/ssd/rocketleague"
if [[ "$1" == *.AppImage ]]; then
  run=("$(readlink -f "$1")" --no-sandbox)
  # (Its own temp folder: another check may be unpacking the same AppImage right now.)
  export HOME="$work/home" TMPDIR="$work/tmp" RLJ_FIND_INSTALL=1
  mkdir -p "$TMPDIR"
  # It's early afternoon here, so that everything below happens on one day.
  k=$((14 - 10#$(date -u +%H)))
  if [ $k -ge 0 ]; then export TZ="Etc/GMT-$k"; else export TZ="Etc/GMT+$((-k))"; fi
  unset XDG_CONFIG_HOME XDG_DATA_HOME
  prefix="$work/ssd/prefixes/rl"
  logs="$prefix/pfx/drive_c/users/steamuser/Documents/My Games/Rocket League/TAGame/Logs"
  heroic="$HOME/.config/heroic"
  mkdir -p "$heroic/legendaryConfig/legendary" "$heroic/GamesConfig"
  printf '{"Sugar":{"app_name":"Sugar","title":"Rocket League\\u00ae","install_path":"%s"}}' "$game" > "$heroic/legendaryConfig/legendary/installed.json"
  printf '{"Sugar":{"winePrefix":"%s"},"version":"v0"}' "$prefix" > "$heroic/GamesConfig/Sugar.json"
else
  run=("$1" . --hidden)
  noshots=1 # a hidden window can only be drawn once per page load
  work="$(cygpath -m "$work")" game="$(cygpath -m "$game")"
  logs="$work/logs"
  export RLJ_RL_LOGS="$logs" RLJ_RL_DIR="$game"
fi
export RLJ_USER_DATA="$work/profile" RLJ_LEADERBOARD_URL="http://127.0.0.1:8798"
unset RLJ_SMOKE_TEST RLJ_SMOKE_OVERLAY
log="$RLJ_USER_DATA/logs/main.log"
mkdir -p "$RLJ_USER_DATA" "$logs" "$game/TAGame/Config"
printf '[TAGame.MatchStatsExporter_TA]\r\nPort=49196\r\nWebPort=%s\r\nPacketSendRate=60\r\n' "$live" > "$game/TAGame/Config/DefaultStatsAPI.ini"
A=A0000000000000000000000000000001 B=B0000000000000000000000000000002 C=C0000000000000000000000000000003
D=D0000000000000000000000000000004 E=E0000000000000000000000000000005 F=F0000000000000000000000000000006
G=60000000000000000000000000000007
node "$here/ci-freeplay-seed.mjs" "$RLJ_USER_DATA"
# The app said how A ended (a notice), but A isn't in the journal. A Ranked 1s game was added by hand.
node -e '
const fs = require("fs"), f = process.argv[1] + "/journal.json", j = JSON.parse(fs.readFileSync(f));
Object.assign(j.settings, { liveGamePort: Number(process.argv[2]), timerOverlay: false });
j.seasons[0].days[3].entries.push({ id: "h1", activityId: "act-1s", measure: "amount", amount: 1, wins: 1, losses: 0, createdAt: new Date().toISOString() });
j.notifications = [{ id: "n1", at: new Date(Date.now() - 40 * 60000).toISOString(), read: true, kind: "sync", title: "Ranked 2s game logged", body: "Win 4–1 · DemoPlayer → Season 1, Day 4" }];
fs.writeFileSync(f, JSON.stringify(j));' "$RLJ_USER_DATA" "$live"
# C is still being played.
node "$here/fake-rl-log.mjs" "$logs/Launch.log" $A:11:40 $B:11:30:left $G:10:20 $C:11:0:open

finish() { [ -n "${app:-}" ] && kill "$app" 2>/dev/null; [ -n "${fake:-}" ] && kill "$fake" 2>/dev/null; [[ "$1" == *.AppImage ]] && pkill -f "remote-debugging-port=$port" 2>/dev/null; }
trap 'finish "$run"' EXIT
fail() { echo "FAIL: $1"; echo "---- main.log"; cat "$log" 2>/dev/null; echo "---- journal"; games; echo "---- app"; tail -20 "$work/app.log" 2>/dev/null; page "1" games-failed; exit 1; }
has() { for _ in $(seq 1 $(($1 * 4))); do grep -qF -- "$2" "$log" 2>/dev/null && return 0; sleep 0.25; done; return 1; }
page() {
  node -e 'require("fs").writeFileSync(process.argv[1], JSON.stringify([{ eval: process.argv[2], wait: 400, ...(process.argv[3] ? { shot: process.argv[3] } : {}) }]))' "$work/step.json" "$1" "$([ -n "${noshots:-}" ] || echo "${2:-}")"
  timeout 20 node "$here/cdp.mjs" $port "$shots" "$work/step.json" 2>&1
}
shows() { for _ in $(seq 1 30); do page "document.body.innerText.toLowerCase().includes('$1'.toLowerCase())" | grep -q 'eval: true' && return 0; sleep 0.3; done; return 1; }
click() { page "(() => { const b = [...document.querySelectorAll('$1')].find((b) => b.textContent.includes('$2')); b.click(); return 'clicked ' + b.textContent; })()"; }
# The games in the journal on disk: id, result, score, whether it only comes from the log.
games() { node -e 'for (const m of JSON.parse(require("fs").readFileSync(process.argv[1] + "/journal.json")).matches ?? []) console.log(m.guid, m.result, `${m.teamScore ?? ""}-${m.opponentScore ?? ""}`, m.leftEarly ? "left" : "", m.fromLog ? "log" : "app")' "$RLJ_USER_DATA"; }
saved() { for _ in $(seq 1 $(($1 * 2))); do games | grep -qE -- "$2" && return 0; sleep 0.5; done; return 1; }
start() {
  "${run[@]}" --remote-debugging-port=$port >> "$work/app.log" 2>&1 &
  app=$!
  for _ in $(seq 1 90); do page "document.querySelectorAll('.nav-item, aside button').length" 2>/dev/null | grep -q 'eval: [1-9]' && break; sleep 0.5; done
}

start
has 20 'games check {"logs":1,"games":3,' || fail "Rocket League's log wasn't read"
has 5 'journal: games compared {"played":3,"added":2,"missing":1}' || fail "the missing games weren't found"
saved 5 "$A win 4-1 +log" || fail "the first game wasn't added with its result"
saved 5 "$B loss - left log" || fail "the game that was left wasn't added"
games | grep -q "$C" && fail "a game that's still being played was added"
games | grep -q "$G" && fail "a game that may have been added by hand was added again"
shows "1 game you played isn’t in your journal" || fail "the seasons page doesn't say so"
page "1" games-1-home
click '.missing-banner button' See
shows 'You added 1 game by hand that day' || fail "the page with the missing games doesn't open"
page "1" games-2-missing
click '.mg-row button' 'Already there'
shows 'All 2 games' || fail "the page doesn't say everything is there now"

# A match that's already on when the app connects.
FAKE_GUID=$D FAKE_TTL=30000 node "$here/fake-stats-api.mjs" $live DemoPlayer late > "$work/fake.log" 2>&1 &
fake=$!
has 25 'match finished {"playlist":11' || fail "the match that was already on when the app connected wasn't logged"
saved 5 "$D win 1-0 +app" || fail "it isn't in the journal"
has 5 'game logged 11' || fail "the app didn't confirm that the game is saved"
grep -q '"replay":true' "$log" && fail "a match was taken for a saved replay"
click 'aside button, .nav-item' Season
sleep 0.5
page "1" games-3-logged

# Killed. E ends while the app is gone, F was seen but the journal with it was never saved.
kill -9 "$app" "$fake" 2>/dev/null
[[ "$1" == *.AppImage ]] && pkill -9 -f "remote-debugging-port=$port"
app="" fake=""
sleep 1
node "$here/fake-rl-log.mjs" "$logs/Launch.log" $A:11:40 $B:11:30:left $G:10:20 $D:11:12 $E:13:4
node -e '
const fs = require("fs"), dir = process.argv[1];
const me = { name: "DemoPlayer", primaryId: "Epic|fake-me|0", teamNum: 0 };
fs.appendFileSync(dir + "/games.jsonl", JSON.stringify({ game: { guid: process.argv[2], endedAt: new Date(Date.now() - 8 * 60000).toISOString(), playlistId: 10, winnerTeamNum: 1, leftEarly: false, overtime: false, teams: [{ teamNum: 0, score: 2 }, { teamNum: 1, score: 3 }], players: [{ ...me, score: 200, goals: 2, assists: 0, saves: 1, shots: 3, demos: 0 }], localPlayer: me } }) + "\n");' "$RLJ_USER_DATA" $F
start
saved 20 "$E unknown - +log" || fail "a game that ended while the app was closed wasn't added"
saved 5 "$F loss 2-3 +app" || fail "a game that wasn't saved before the crash wasn't added"
[ "$(games | sort | uniq -c | awk '$1 > 1')" = "" ] || fail "a game is in the journal twice"
[ "$(games | wc -l)" = 5 ] || fail "there should be 5 games"
click 'aside button, .nav-item' Accounts
shows 'All 5 games' || fail "the Accounts page doesn't say that every game is there"
click '.games-check button' Open
shows 'Who won?' || fail "it doesn't ask who won the game it only knows from the log"
page "1" games-4-who-won
click '.who-won button' Win
saved 5 "$E win - +log" || fail "saying who won doesn't count"
echo "---- main.log"
cat "$log"
echo "---- journal"
games
echo GAMES_CHECK_OK

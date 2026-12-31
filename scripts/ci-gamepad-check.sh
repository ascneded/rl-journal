#!/usr/bin/env bash
# CI (run inside a desktop session): a normal controller (a pretend one, ci-fake-gamepad.py, real from the kernel up).
# - With the game open and no timer, RB opens the routines over the game; the D-pad and the left stick move, A starts one,
#   B closes; with a paused timer A resumes it.
# - The Free Play question: a press of Start (the game's own menu button) is no answer, and it waits. Holding Start is yes,
#   and that one hold doesn't pause the timer it started.
# Usage: ci-gamepad-check.sh <AppImage> <folder for screenshots>
set -u
appimage="$(readlink -f "$1")"
shots="$2"
here="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$shots"
work="$(mktemp -d)"
# (A temp folder of its own: checks that run at the same time would unpack the AppImage over each other.)
export RLJ_USER_DATA="$work/profile" HOME="$work/home" TMPDIR="$work/tmp"
mkdir -p "$TMPDIR"
unset XDG_CONFIG_HOME XDG_DATA_HOME RLJ_SMOKE_TEST RLJ_SMOKE_OVERLAY RLJ_FIND_INSTALL
log="$RLJ_USER_DATA/logs/main.log"
pad="$work/pad"
port=9380
mkdir -p "$RLJ_USER_DATA" "$HOME" "$pad"
root=""
[ "$(id -u)" = 0 ] || root="sudo"
node "$here/ci-freeplay-seed.mjs" "$RLJ_USER_DATA" routines
node -e 'const fs=require("fs"),f=process.argv[1]+"/journal.json",j=JSON.parse(fs.readFileSync(f));j.settings.liveGamePort=49210;fs.writeFileSync(f,JSON.stringify(j))' "$RLJ_USER_DATA"

finish() { touch "$pad/stop"; [ -n "${app:-}" ] && kill "$app" 2>/dev/null; pkill -f "remote-debugging-port=$port" 2>/dev/null; }
trap finish EXIT
shot() { import -window root "$shots/$1.png" > /dev/null 2>&1 || true; }
fail() { echo "FAIL: $1"; shot gamepad-failed; echo "---- main.log"; cat "$log" 2>/dev/null; echo "---- controller"; cat "$work/pad.log" 2>/dev/null; ls -l /dev/input; echo "---- app"; tail -20 "$work/app.log" 2>/dev/null; exit 1; }
has() { for _ in $(seq 1 $(($1 * 4))); do grep -qF -- "$2" "${3:-$log}" 2>/dev/null && return 0; sleep 0.25; done; return 1; }
count() { grep -cF -- "$1" "$log" 2>/dev/null; }
times() { for _ in $(seq 1 $(($1 * 4))); do [ "$(count "$3")" = "$2" ] && return 0; sleep 0.25; done; return 1; }
press() { echo "$1" > "$pad/press.new" && mv "$pad/press.new" "$pad/press"; sleep "${2:-0.6}"; }
page() {
  node -e 'require("fs").writeFileSync(process.argv[1], JSON.stringify([{ eval: process.argv[2], wait: 100 }]))' "$work/step.json" "$1"
  timeout 20 node "$here/cdp.mjs" $port "$shots" "$work/step.json" 2>&1
}

$root python3 "$here/ci-fake-gamepad.py" "$pad" > "$work/pad.log" 2>&1 &
has 10 'plugged in' "$work/pad.log" || fail "the pretend controller couldn't be made"
sleep 1
$root chmod a+rw /dev/input/js* /dev/input/event* # a desktop gives its user access by itself
[ -e /dev/input/js0 ] || fail "the kernel has no joystick device for it"

bash -c 'exec -a RocketLeague.exe sleep 240' &
xterm -class steam_app_default -T 'Rocket League (64-bit, DX11, Cooked)' -bg darkgreen -fullscreen -e 'sleep 240' &
"$appimage" --no-sandbox --remote-debugging-port=$port > "$work/app.log" 2>&1 &
app=$!
has 60 'game connection: waiting' || fail "the app didn't start"
for _ in $(seq 1 20); do rl="$(xdotool search --name '^Rocket League \(64' 2>/dev/null | head -n 1)"; [ -n "$rl" ] && break; sleep 0.5; done
[ -n "$rl" ] || fail "no stand-in game window"
in_front() { [ "$(xdotool getactivewindow 2>/dev/null)" = "$rl" ]; }
# (The app's own window comes to the front a moment after it says it's ready.)
sleep 2
for _ in $(seq 1 10); do xdotool windowactivate "$rl"; sleep 1; in_front && break; done
in_front || fail "the stand-in game isn't in front"

# The app looks for the game every now and then (12 s), and the engine shows a controller from its first press on.
for _ in $(seq 1 25); do press rb 1; grep -qF 'routine picker opened' "$log" && break; done
grep -qF 'routine picker {"source":"controller"}' "$log" || fail "RB did nothing with the game open"
[ "$(count 'routine picker opened')" = 1 ] || fail "one press opened them more than once"
sleep 1
shot gamepad-1-list
press down
press up
press stick-down
press a
has 5 '"mode":"down","minutes":20' || fail "down, up, stick down and A didn't start the second routine"
times 5 1 'routine picker closed' || fail "the routines didn't close"
sleep 0.5
in_front || fail "the game isn't in front after starting"
press start
times 3 1 'timer toggle {"source":"controller","running":true}' || fail "Start didn't pause the timer"
press rb 1
times 5 2 'routine picker opened' || fail "RB didn't open them with a paused timer"
press b
times 5 2 'routine picker closed' || fail "B didn't close them"
[ "$(count 'timer toggle')" = 1 ] || fail "moving in the list did something to the timer"
press rb 1
times 5 3 'routine picker opened' || fail "RB didn't open them a third time"
press a
times 5 1 'timer toggle {"source":"app","running":false}' || fail "A didn't resume the paused timer"
[ "$(count 'timer started')" = 1 ] || fail "resuming started another timer"
page "window.rlj.timerControl('cancel').then(() => 'cancelled')"

FAKE_FREEPLAY_SECONDS=300 FAKE_TTL=300000 node "$here/fake-stats-api.mjs" 49210 DemoPlayer freeplay > "$work/fake.log" 2>&1 &
has 20 'game connection: playlist 9' || fail "Free Play wasn't seen"
has 75 'overlay prompt {"kind":"freeplay"' || fail "Free Play wasn't offered after a minute"
sleep 2
shot gamepad-2-question
press start
press back
press start
sleep 1
grep -q '"answer"' "$log" && fail "a short press answered the question"
[ "$(count 'overlay prompt {"kind":"freeplay","tone":"ask"}')" = 1 ] || fail "the question didn't stay"
press "start 1.4" 2.5
has 3 'overlay prompt {"kind":"freeplay","answer":"yes","source":"controller"}' || fail "holding Start didn't say yes"
has 5 '"mode":"up"' || fail "Free Play isn't being tracked"
[ "$(count 'timer toggle')" = 2 ] || fail "the hold that said yes paused the timer as well"
grep -q 'timer paused' "$log" && fail "a timer was paused by itself"
press start
times 3 2 'timer toggle {"source":"controller","running":true}' || fail "Start doesn't pause the Free Play timer"
echo "---- main.log"
cat "$log"
echo GAMEPAD_CHECK_OK

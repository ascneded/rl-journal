#!/usr/bin/env bash
# CI (run inside a desktop session: X11 or XWayland): the routines over the game (F4) and the choice of app icon.
# - F4 opens them above a fullscreen stand-in game, which keeps the focus; ↓ and Enter start the second routine for today:
#   its timer runs, the list closes and the game is still in front.
# - With that timer paused, F4 and Enter resume it. F4 again and Esc close the list.
# - An icon chosen in the app is used for its window and, for the AppImage, in the app menu.
# Usage: ci-routines-check.sh <AppImage> <folder for screenshots>. SHOT = command that takes a screenshot to $1.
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
port=9379
mkdir -p "$RLJ_USER_DATA" "$HOME"
node "$here/ci-freeplay-seed.mjs" "$RLJ_USER_DATA" routines

finish() { [ -n "${app:-}" ] && kill "$app" 2>/dev/null; pkill -f "remote-debugging-port=$port" 2>/dev/null; [ -n "${xgame:-}" ] && kill "$xgame" 2>/dev/null; }
trap finish EXIT
shot() { ${SHOT:-import -window root} "$shots/$1.png" > /dev/null 2>&1 || true; }
fail() { echo "FAIL: $1"; shot routines-failed; echo "---- main.log"; cat "$log" 2>/dev/null; echo "---- windows"; xwininfo -root -tree 2>/dev/null | head -60; echo "---- app"; tail -20 "$work/app.log" 2>/dev/null; exit 1; }
has() { for _ in $(seq 1 $(($1 * 4))); do grep -qF -- "$2" "$log" 2>/dev/null && return 0; sleep 0.25; done; return 1; }
count() { grep -cF -- "$1" "$log" 2>/dev/null; }
# times <seconds> <how often> <text>
times() { for _ in $(seq 1 $(($1 * 4))); do [ "$(count "$3")" = "$2" ] && return 0; sleep 0.25; done; return 1; }
page() {
  node -e 'require("fs").writeFileSync(process.argv[1], JSON.stringify([{ eval: process.argv[2], wait: 100 }]))' "$work/step.json" "$1"
  timeout 20 node "$here/cdp.mjs" $port "$shots" "$work/step.json" 2>&1
}
window() { xdotool search --name "$1" 2>/dev/null | head -n 1; }

"$appimage" --no-sandbox --remote-debugging-port=$port > "$work/app.log" 2>&1 &
app=$!
has 60 'game connection: waiting' || fail "the app didn't start"
if ! pgrep -f '^RocketLeague.exe' > /dev/null; then
  sleep 3
  xdotool key F4
  sleep 1
  grep -q 'routine picker' "$log" && fail "F4 is taken while Rocket League isn't open"
fi

bash -c 'exec -a RocketLeague.exe sleep 200' &
xterm -class steam_app_default -T 'Rocket League (64-bit, DX11, Cooked)' -bg darkgreen -fullscreen -e 'sleep 200' &
xgame=$!
rl=""
for _ in $(seq 1 30); do rl="$(window '^Rocket League \(64')"; [ -n "$rl" ] && break; sleep 0.5; done
[ -n "$rl" ] || fail "no stand-in game window"
xdotool windowactivate "$rl"
sleep 1
in_front() { [ "$(xdotool getactivewindow 2>/dev/null)" = "$rl" ]; }
in_front || fail "the stand-in game isn't in front"

# The app looks for the game every now and then (12 s).
for _ in $(seq 1 25); do xdotool key F4; sleep 1; grep -qF 'routine picker opened' "$log" && break; done
grep -qF 'routine picker {"source":"hotkey"}' "$log" || fail "F4 did nothing with the game open"
sleep 1.5
id="$(window '^RL Journal NewPath routines$')"
[ -n "$id" ] || fail "no window with the routines"
xwininfo -id "$id" | tee "$shots/routines.txt"
grep -q 'Map State: IsViewable' "$shots/routines.txt" || fail "the routines aren't visible"
grep -q 'Override Redirect State: yes' "$shots/routines.txt" || fail "the window manager manages the routines (it would take the focus)"
in_front || fail "the routines took the game's focus"
shot routines-1-list

xdotool key Down
sleep 0.5
xdotool key Return
has 5 '"mode":"down","minutes":20' || fail "Enter didn't start the second routine"
has 5 'routine picker closed' || fail "the routines didn't close"
sleep 1.5
in_front || fail "the game isn't in front after starting"
grep -q 'timer paused' "$log" && fail "the timer was paused"
has 5 'overlay shown' || fail "the timer isn't on the overlay"
shot routines-2-started

page "window.rlj.timerControl('pause').then((t) => 'paused ' + (t.startedAt === null))" | grep -q 'paused true' || fail "the timer didn't pause"
toggles="$(count 'timer toggle')"
xdotool key F4
times 5 2 'routine picker opened' || fail "F4 didn't open them again"
sleep 1.5
shot routines-3-resume
xdotool key Return
times 5 $((toggles + 1)) 'timer toggle {"source":"app","running":false}' || fail "Enter didn't resume the paused timer"
times 5 2 'routine picker closed' || fail "the routines didn't close after resuming"
[ "$(count 'timer started')" = 1 ] || fail "resuming started another timer"

xdotool key F4
times 5 3 'routine picker opened' || fail "F4 didn't open them a third time"
sleep 0.7
xdotool key Escape
times 5 3 'routine picker closed' || fail "Esc didn't close them"
xdotool key F4
times 5 4 'routine picker opened' || fail "F4 didn't open them a fourth time"
sleep 0.7
xdotool key F4
times 5 4 'routine picker closed' || fail "F4 didn't close them"
in_front || fail "the game isn't in front any more"

# The icon: window and app menu.
entry="$HOME/.local/share/applications/rl-journal.desktop"
icons="$HOME/.local/share/icons/hicolor/512x512/apps"
main="$(window '^RL Journal NewPath$')"
# (Written out as numbers: xprop only draws small icons, and stops after 500,000 bytes.)
icon() { xprop -id "$main" -len 20000000 -f _NET_WM_ICON 32x ' = $0+\n' _NET_WM_ICON | md5sum; }
xprop -id "$main" -len 20000000 -f _NET_WM_ICON 32x ' = $0+\n' _NET_WM_ICON | head -c 60 | grep -q 0x || fail "the window has no icon"
menu() { for _ in $(seq 1 20); do grep -qx "Icon=$1" "$entry" 2>/dev/null && return 0; sleep 0.25; done; return 1; }
menu rl-journal || fail "no menu entry with the normal icon"
before="$(icon)"
page "window.rlj.iconChoose('sunset').then((s) => 'icon ' + s.choice)" | grep -q 'icon sunset' || fail "the icon wasn't changed"
menu rl-journal-sunset || fail "the menu entry has the old icon"
cmp "$icons/rl-journal-sunset.png" "$here/../assets/icon-sunset.png" || fail "the icon in the menu isn't the chosen one"
sleep 0.5
[ -e "$icons/rl-journal.png" ] && fail "the old icon file is still there"
[ "$(icon)" != "$before" ] || fail "the window has the old icon"
page "window.rlj.iconChoose('blade').then((s) => 'icon ' + s.choice)" | grep -q 'icon blade' || fail "the icon wasn't changed back"
menu rl-journal || fail "the menu entry didn't go back to the normal icon"
sleep 0.5
[ "$(icon)" = "$before" ] || fail "the window's icon didn't go back"
cmp "$icons/rl-journal.png" "$here/../assets/icon.png" || fail "the normal icon isn't back in the menu"
grep -q 'keys are taken' "$log" && fail "keys of the list were taken"
echo "---- main.log"
cat "$log"
echo ROUTINES_CHECK_OK

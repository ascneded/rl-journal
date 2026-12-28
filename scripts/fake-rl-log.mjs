// Writes a log like Rocket League's own (only the lines the app looks at), for testing the check for missing games.
// Usage: node scripts/fake-rl-log.mjs <file> <match> [<match> …]
//   match = <32-digit hex id>:<playlist>:<minutes ago it ended>[:left | :open]
import { writeFileSync } from 'node:fs';

const [file, ...matches] = process.argv.slice(2);
const now = Date.now();
const all = matches.map((m) => {
  const [guid, playlist, ago, how] = m.split(':');
  return { guid, playlist, end: now - Number(ago) * 60_000, how };
});
const start = Math.min(...all.map((m) => m.end)) - 10 * 60_000;
const lines = ['Log: Log file open', '[0000.01] Init: Version: 1'];
const say = (t, text) => lines.push(`[${((t - start) / 1000).toFixed(2).padStart(7, '0')}] ${text}`);
const two = (n) => String(n).padStart(2, '0');
const map = (t, where) => {
  const d = new Date(t);
  say(t, `Log: LoadMap: ${where}?Name=Someone?game=TAGame.GameInfo_Soccar_TA`);
  say(t, `Log: Bringing World ${where} up for play (0) at ${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())}-${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}`);
};
map(start + 1000, 'MENU_Main_p');
for (const m of all) {
  const from = m.end - 6 * 60_000;
  const d = new Date(from).toISOString();
  say(from, `Matchmaking: StartMatchmaking at ${d.slice(0, 10)} ${d.slice(11, 19)} in EU1 for playlists ${m.playlist} on game server `);
  say(from + 5000, `JoinGame: StartJoin Reservation=((ServerName="EU1-test",Playlist=${m.playlist},Region="EU")) JoinSettings=((PlaylistId=${m.playlist}))`);
  map(from + 9000, '127.0.0.1:9028/Stadium_P');
  say(from + 15_000, `ScriptLog: MatchGUID: ${m.guid}`);
  if (!m.how) {
    say(m.end, 'XPProgression: GFxHUD_TA.HandleGameStateChanged Current player match score = 312, UniqueId=(Epic|fake-me|0), with total match time = 300.2 seconds, with total net time = 1seconds');
    say(m.end, 'ScriptLog: Match Ended - [Reservation: , MatchID: ]');
  }
  if (m.how !== 'open') map(m.end + 5000, 'MENU_Main_p');
}
writeFileSync(file, `${lines.join('\r\n')}\r\n`);

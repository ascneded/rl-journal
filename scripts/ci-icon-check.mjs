// CI (Windows, GitHub's machine only: it uses the installed app and the machine's own shortcuts): an icon chosen in the app
// goes on the desktop and Start menu shortcuts, stays after a restart, and the normal one comes back from the program.
// Usage: node scripts/ci-icon-check.mjs (after installing the app)
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';

if (!process.env.CI) throw new Error('only for the machines of GitHub Actions');
const profile = mkdtempSync(join(tmpdir(), 'rlj-icon-'));
const port = 9381;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, ok, ms = 20_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) {
    const got = await ok();
    if (got) return got;
  }
  throw new Error(what);
};
/** Icon and program of every shortcut to the app. */
const shortcuts = () =>
  JSON.parse(
    execFileSync('powershell', [
      '-NoProfile',
      '-Command',
      `$s = New-Object -ComObject WScript.Shell; $dirs = [Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'); ConvertTo-Json @(Get-ChildItem $dirs -Recurse -Filter *.lnk | ForEach-Object { $l = $s.CreateShortcut($_.FullName); if ($l.TargetPath -like '*RL Journal.exe') { @{ file = $_.FullName; icon = $l.IconLocation; target = $l.TargetPath } } })`,
    ]).toString() || '[]',
  );
let app;
const start = async () => {
  app = spawn(shortcuts()[0].target, ['--hidden', `--remote-debugging-port=${port}`], { env: { ...process.env, RLJ_USER_DATA: profile }, stdio: 'ignore' });
  const page = await until('the app did not start', async () => {
    const list = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json(), () => []);
    return list.find((t) => t.type === 'page' && t.url.includes('index.html'));
  }, 60_000);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.once('open', r));
  let id = 0;
  const waiting = new Map();
  ws.on('message', (m) => {
    const msg = JSON.parse(m.toString());
    waiting.get(msg.id)?.(msg.result?.result?.value);
    waiting.delete(msg.id);
  });
  const js = (expression) => new Promise((r) => (waiting.set(++id, r), ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }))));
  await until('no page', () => js('document.body.innerText.length > 20'));
  return js;
};
const stop = async () => {
  try {
    execFileSync('taskkill', ['/pid', String(app.pid), '/t', '/f'], { stdio: 'ignore' });
  } catch {
    // gone already
  }
  await sleep(1500);
};
const icons = (ok) => until('the shortcuts have another icon', () => shortcuts().every((s) => ok(s.icon)), 20_000);
const own = (icon) => /app-icon-\d+\.ico,0$/.test(icon) && existsSync(icon.replace(/,0$/, ''));
const program = (icon) => !/app-icon-/.test(icon);
let failed = false;
try {
  console.log('installed:', shortcuts());
  if (shortcuts().length < 2) throw new Error('there should be a desktop and a Start menu shortcut');
  let js = await start();
  await icons(program);
  if ((await js("window.rlj.iconChoose('sunset').then((s) => s.choice)")) !== 'sunset') throw new Error("the icon wasn't changed");
  await icons(own);
  console.log('sunset:', shortcuts());
  const first = shortcuts()[0].icon;
  await js("window.rlj.iconChoose('comet').then((s) => s.choice)");
  await icons((i) => own(i) && i !== first);
  await stop();
  js = await start();
  if ((await js('window.rlj.iconGet().then((s) => s.choice)')) !== 'comet') throw new Error("the choice didn't stay after a restart");
  await icons(own);
  await js("window.rlj.iconChoose('blade').then((s) => s.choice)");
  await icons(program);
  console.log('red blade:', shortcuts());
  console.log('ICON_CHECK_OK');
} catch (e) {
  failed = true;
  console.log('FAIL:', e.message, shortcuts());
  try {
    console.log(readFileSync(join(profile, 'logs', 'main.log'), 'utf8'));
  } catch {
    // no log
  }
} finally {
  await stop();
}
process.exit(failed ? 1 : 0);

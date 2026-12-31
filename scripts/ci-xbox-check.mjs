// CI (Windows): the shortcuts of an Xbox-type controller while another window is in front, like in the game. The
// controller is a pretend one (ci-virtual-xbox.cjs, a real driver), the app is the real one. A named pipe stands in for
// the Tarantula's USB channel with the extra buttons (RLJ_FAKE_PAD).
// 1.64: and the routines over a stand-in game (a window of a program called RocketLeague.exe), opened, moved in and started
// with the controller, and with F4 and the keyboard. The game has to be in front again after each.
// Usage: node scripts/ci-xbox-check.mjs <app.exe> <folder for screenshots> [more arguments for the app]
import { spawn, execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';

const require = createRequire(import.meta.url);
const { plugIn } = require('./ci-virtual-xbox.cjs');
const koffi = require('koffi');
const user32 = koffi.load('user32.dll');
const findWindow = user32.func('intptr __stdcall FindWindowW(intptr cls, str16 title)');
const setPos = user32.func('int __stdcall SetWindowPos(intptr hwnd, intptr after, int x, int y, int w, int h, uint32 flags)');
const setCursor = user32.func('int __stdcall SetCursorPos(int x, int y)');
const mouse = user32.func('void __stdcall mouse_event(uint32 flags, uint32 x, uint32 y, uint32 data, uintptr extra)');
const keyboard = user32.func('void __stdcall keybd_event(uint8 key, uint8 scan, uint32 flags, uintptr extra)');
const foreground = user32.func('intptr __stdcall GetForegroundWindow()');
const [exe, shots, ...args] = process.argv.slice(2);
const port = 9378;
const pipe = `\\\\.\\pipe\\rlj-ci-pad-${process.pid}`;
const profile = mkdtempSync(join(tmpdir(), 'rlj-xbox-'));
mkdirSync(shots, { recursive: true });
execFileSync(process.execPath, [new URL('./ci-freeplay-seed.mjs', import.meta.url).pathname.slice(1), profile, 'routines']);
// (This check records its own shortcuts.)
const journal = JSON.parse(readFileSync(join(profile, 'journal.json'), 'utf8'));
Object.assign(journal.settings, { padPause: [], padFinish: [], padRoutines: [] });
writeFileSync(join(profile, 'journal.json'), JSON.stringify(journal));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = () => {
  try {
    return readFileSync(join(profile, 'logs', 'main.log'), 'utf8');
  } catch {
    return '';
  }
};
const until = async (what, ok, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
    const got = await ok();
    if (got) return got;
  }
  throw new Error(what);
};
const count = (text) => log().split(text).length - 1;
const titleOf = user32.func('int __stdcall GetWindowTextW(intptr hwnd, _Out_ uint16 *text, int size)');
const classOf = user32.func('int __stdcall GetClassNameW(intptr hwnd, _Out_ uint16 *text, int size)');
const visible = user32.func('int __stdcall IsWindowVisible(intptr hwnd)');
const text = (fn, hwnd) => {
  const chars = new Uint16Array(200);
  return String.fromCharCode(...chars.subarray(0, fn(hwnd, chars, 200)));
};
const describe = (hwnd) => (hwnd ? `${hwnd} "${text(titleOf, hwnd)}" (${text(classOf, hwnd)}, visible ${visible(hwnd)})` : 'none');
/** The whole screen, for looking at what went wrong. */
const desktop = (name) => {
  try {
    execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $b = [System.Windows.Forms.SystemInformation]::VirtualScreen; $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size); $i.Save('${join(shots, `${name}.png`)}')`], { stdio: 'inherit' });
  } catch {
    console.log('no picture of the screen');
  }
};
/** Brings a window to the front the way a person does: it's put on top and clicked, on its title bar. */
const bringForward = (title) =>
  until(`"${title}" doesn't come to the front`, () => {
    const hwnd = findWindow(0, title);
    if (!hwnd) return false;
    if (foreground() === hwnd) return true;
    setPos(hwnd, -1, 0, 0, 900, 600, 0x10 | 0x40);
    setCursor(420, 6);
    mouse(2, 0, 0, 0, 0);
    mouse(4, 0, 0, 0, 0);
    setPos(hwnd, -2, 0, 0, 0, 0, 0x13);
    return false;
  }, 45_000);

// The extra buttons: 0x12 reports 200 times a second, but only while the keep-alive comes in.
let extra = [0, 0];
let alive = 0;
const unexpected = [];
net
  .createServer((s) => {
    s.on('data', (d) => {
      for (let at = 0; at < d.length; at += 64) {
        if (d[at] === 0x0f && d[at + 1] === 0xf2 && d.subarray(at + 2, at + 64).every((b) => !b)) alive = Date.now();
        else unexpected.push(d.subarray(at, at + 64).toString('hex'));
      }
    });
    const t = setInterval(() => {
      if (Date.now() - alive > 1200) return;
      const r = Buffer.alloc(64);
      r.set([0x12, 128, 128, 128, 128, 0x0f]);
      r.set(extra, 60);
      s.write(r);
    }, 5);
    s.on('error', () => undefined);
    s.on('close', () => clearInterval(t));
  })
  .listen(pipe);

const pad = plugIn();
await pad.set();
const app = spawn(exe, [...args, `--remote-debugging-port=${port}`], { env: { ...process.env, RLJ_USER_DATA: profile, RLJ_FAKE_PAD: pipe }, stdio: 'ignore' });
// The other window. Opened first: that can take half a minute on GitHub's machine.
const form = (program, title) => spawn(program, ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.Form; $f.Text = '${title}'; [void]$f.ShowDialog()`], { stdio: 'ignore' });
const front = form('powershell', 'In front');
const gameExe = join(profile, 'RocketLeague.exe');
copyFileSync(join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), gameExe);
let game;
let ws;
let failed = false;
try {
  const page = await until('the app did not start', async () => {
    const list = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json(), () => []);
    return list.find((t) => t.type === 'page' && !/overlay|devtools|picker|routines|maps/.test(t.url));
  }, 60_000);
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.once('open', r));
  let id = 0;
  const waiting = new Map();
  ws.on('message', (m) => {
    const msg = JSON.parse(m.toString());
    waiting.get(msg.id)?.(msg.result);
    waiting.delete(msg.id);
  });
  const send = (method, params = {}) => new Promise((r) => (waiting.set(++id, r), ws.send(JSON.stringify({ id, method, params }))));
  const js = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.value;
  const shot = async (name) => writeFileSync(join(shots, `${name}.png`), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  const shows = (text) => until(`the page doesn't say "${text}"`, () => js(`document.body.innerText.includes(${JSON.stringify(text)})`), 5000);
  const click = (selector, find) => js(`[...document.querySelectorAll(${JSON.stringify(selector)})]${find}.click()`);
  const browser = () => js(`JSON.stringify([...navigator.getGamepads()].filter(Boolean).map((p) => ({ id: p.id, mapping: p.mapping, held: p.buttons.flatMap((b, i) => (b.pressed ? [i] : [])) })))`);
  /** Holds buttons for a moment. */
  const press = async (names, bits = [0, 0]) => {
    await pad.set(...names);
    extra = bits;
    await sleep(200);
    const seen = await browser();
    await pad.set();
    extra = [0, 0];
    await sleep(500);
    return seen;
  };

  await until('no page', () => js('document.body.innerText.length > 20'));
  await sleep(1500);
  await bringForward(await js('document.title'));
  let seen = '';
  for (let i = 0; i < 12 && !seen.includes('"held":[0]'); i++) seen = await press(['a']);
  console.log('app in front, focus:', await js('document.hasFocus()'), 'the page sees A:', seen);
  await click('.nav-item, nav a, nav button, aside button', ".find((b) => b.textContent.includes('Settings'))");
  await click('[role=tab]', ".find((b) => b.textContent.includes('Timer'))");
  const record = async (n) => {
    await click('.shortcut-key', `.filter((b) => b.querySelector('.lucide-gamepad-2, .lucide-gamepad2'))[${n}]`);
    await shows('Hold the buttons together, then let go.');
    await sleep(200);
  };
  const startTimer = (name) => js(`window.rlj.timerStart({ activityId: 'none', label: 'Training', activityName: '${name}', seasonId: 'season-1', dayId: 'day-3', date: new Date().toISOString().slice(0, 10), durationMs: 600000 }).then((t) => t.id)`);

  await record(0);
  await press(['b']);
  await shows('Saved: B.');
  await record(1);
  await press(['lb', 'rt']);
  await shows('Saved: LB + RT.');
  await js("document.querySelector('.shortcut-key')?.scrollIntoView({ block: 'center' })");
  await shot('xbox-1-recorded');

  // Another program in front, like the game.
  await bringForward('In front');
  await until('the app is still in front', async () => !(await js('document.hasFocus()')), 10_000);
  await sleep(1000);
  await startTimer('Air dribbles');
  await until('no timer', () => count('timer started'));
  console.log('another window in front, focus:', await js('document.hasFocus()'), 'the page sees B:', await press(['b']));
  const toggles = (running) => count(`timer toggle {"source":"controller","running":${running}}`);
  if (toggles(true) !== 1) throw new Error("B didn't pause the timer (once) with another window in front");
  await press(['b']);
  if (toggles(false) !== 1) throw new Error("B didn't start it again");
  await press(['lb']);
  await press(['rt']);
  if (count('timer finish')) throw new Error('half of LB + RT finished the timer');
  await press(['lb', 'rt']);
  await until("LB + RT didn't finish the timer", () => count('timer finish {"source":"controller"'), 3000);

  // The Tarantula's own buttons, recorded with the window behind another one as well.
  await record(0);
  await press([], [0, 0x01]);
  await shows('Saved: C1.');
  await startTimer('Flicks');
  await until('no second timer', () => count('timer started') === 2);
  await press([], [0, 0x01]);
  if (toggles(true) !== 2) throw new Error("C1 didn't pause the timer");
  if (unexpected.length) throw new Error(`the app sent something else to the controller: ${unexpected[0]}`);
  await js("window.rlj.timerControl('cancel')");

  // The routines over the game.
  await record(3);
  await press(['rb']);
  await shows('Saved: RB.');
  await js("[...document.querySelectorAll('.shortcut-key')].pop().scrollIntoView({ block: 'center' })");
  await shot('xbox-2-routines-setting');
  await press(['rb']);
  if (count('routine picker')) throw new Error('RB opened the routines without the game');
  game = form(gameExe, 'Stand-in game');
  await bringForward('Stand-in game');
  const gameWindow = findWindow(0, 'Stand-in game');
  const back = (after) => until(`the game isn't in front after ${after}`, () => foreground() === gameWindow, 5000);
  const opened = (n) => until(`the routines didn't open (${n})`, () => count('routine picker opened') === n, 5000);
  const closed = (n) => until(`the routines didn't close (${n})`, () => count('routine picker closed') === n, 5000);
  const tap = async (key) => {
    keyboard(key, 0, 0, 0);
    await sleep(60);
    keyboard(key, 0, 2, 0);
    await sleep(500);
  };
  await sleep(4000); // the app looks for the game every 3 s
  await press(['rb']);
  await opened(1);
  await sleep(1500);
  console.log('routines open, in front:', describe(foreground()));
  desktop('xbox-3-routines');
  if (!visible(findWindow(0, 'RL Journal NewPath routines'))) throw new Error('the routines are not on the screen');
  await press(['down']);
  await press(['a']);
  await until("D-pad down and A didn't start the second routine", () => count('"mode":"down","minutes":20'), 5000);
  await closed(1);
  await back('starting a routine');
  await sleep(1200);
  desktop('xbox-4-started');
  if ((await js('window.rlj.timerGet()')).startedAt === null) throw new Error("the routine's timer doesn't run");
  if (count('timer paused {"source":"away"}')) throw new Error('the timer paused while the routines closed');

  const app = (running) => count(`timer toggle {"source":"app","running":${running}}`);
  await js("window.rlj.timerControl('pause')");
  await tap(0x73); // F4
  await opened(2);
  await sleep(700);
  console.log('opened with F4, in front:', describe(foreground()));
  await tap(0x0d); // Enter
  await until("Enter didn't resume the paused timer", () => app(false) === 1, 5000);
  await closed(2);
  await back('resuming with the keyboard');
  await tap(0x73);
  await opened(3);
  await sleep(700);
  await tap(0x1b); // Esc
  await closed(3);
  await back('Esc');
  await press(['rb']);
  await opened(4);
  await press(['rb']);
  await closed(4);
  await back('closing with the controller');
  if (count('timer started') !== 3) throw new Error('resuming started another timer');
  await js("window.rlj.timerControl('cancel')");
  console.log('XBOX_CHECK_OK');
} catch (e) {
  failed = true;
  console.log('FAIL:', e.message);
  console.log('in front:', describe(foreground()), '| the app:', describe(findWindow(0, 'RL Journal NewPath')));
  desktop('xbox-failed');
} finally {
  console.log('---- main.log');
  console.log(log());
  front.kill();
  game?.kill();
  ws?.close();
  app.kill();
  try {
    execFileSync('taskkill', ['/pid', String(app.pid), '/t', '/f'], { stdio: 'ignore' });
  } catch {
    // gone already
  }
  pad.unplug();
}
process.exit(failed ? 1 : 0);

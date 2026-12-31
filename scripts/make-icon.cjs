// Renders the app's icons (SVG) to PNG using Electron's offscreen rendering.
// Run with: npm run icon
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
// build/icon.svg is the app's own icon (installers, exe). The others can be picked in Settings → Appearance
// (src/shared/icons.ts); the app shows the same SVG files.
const ICONS = [
  { svg: 'build/icon.svg', png: ['build/icon.png', 'assets/icon.png'] },
  { svg: 'build/icon-comet.svg', png: ['assets/icon-comet.png'] },
  { svg: 'build/icon-sunset.svg', png: ['assets/icon-sunset.png'] },
];
const only = process.argv.slice(2).filter((a) => /\.svg$/.test(a));

app.whenReady().then(async () => {
  for (const icon of ICONS) {
    if (only.length && !only.includes(icon.svg)) continue;
    const svg = fs.readFileSync(path.join(root, icon.svg), 'utf8');
    const win = new BrowserWindow({
      width: 512,
      height: 512,
      show: false,
      frame: false,
      transparent: true,
      webPreferences: { offscreen: true },
    });
    await win.loadURL(
      'data:text/html;charset=utf-8,' +
        encodeURIComponent(`<html><body style="margin:0;background:transparent;overflow:hidden">${svg}</body></html>`),
    );
    await new Promise((r) => setTimeout(r, 400));
    const img = await win.webContents.capturePage({ x: 0, y: 0, width: 512, height: 512 });
    const png = img.resize({ width: 512, height: 512 }).toPNG();
    for (const file of icon.png) fs.writeFileSync(path.join(root, file), png);
    console.log(icon.svg, 'written', png.length, 'bytes');
    win.destroy();
  }
  app.quit();
});
app.on('window-all-closed', () => undefined);

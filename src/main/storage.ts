import { app } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { DATA_VERSION } from '../shared/model';
import { log } from './log';

const dataDir = () => app.getPath('userData');
const dataFile = () => path.join(dataDir(), 'journal.json');
const backupDir = () => path.join(dataDir(), 'backups');

export async function loadData(): Promise<unknown | null> {
  try {
    const raw = await readPatiently(dataFile());
    const parsed = JSON.parse(raw);
    await keepPreUpgradeCopy(raw, parsed);
    return parsed;
  } catch (err: any) {
    if (err?.code === 'ENOENT') return null;
    // Corrupt file: keep a copy and try the newest backup.
    try {
      await fs.copyFile(dataFile(), path.join(dataDir(), `journal.corrupt-${Date.now()}.json`));
    } catch {
      /* ignore */
    }
    // (Games since that backup come back by themselves: see gameRecords.ts.)
    log('journal unreadable, using the newest backup', String(err?.message ?? err));
    return loadNewestBackup();
  }
}

/** A file another program holds for a moment isn't a broken one: try again before giving up on it. */
async function readPatiently(file: string) {
  for (let tries = 10; ; tries--) {
    try {
      return await fs.readFile(file, 'utf8');
    } catch (err: any) {
      if (err?.code === 'ENOENT' || tries <= 0) throw err;
      await new Promise((r) => setTimeout(r, 300));
    }
  }
}

/**
 * Before a newer app version migrates an older save file, keep the untouched original
 * (backups/before-upgrade-v<from>-to-v<N>.json). It is never deleted by the daily backup rotation.
 */
async function keepPreUpgradeCopy(raw: string, parsed: any) {
  const from = typeof parsed?.version === 'number' ? parsed.version : 1;
  if (from >= DATA_VERSION) return;
  try {
    await fs.mkdir(backupDir(), { recursive: true });
    const file = path.join(backupDir(), `before-upgrade-v${from}-to-v${DATA_VERSION}.json`);
    await fs.writeFile(file, raw, { encoding: 'utf8', flag: 'wx' }).catch(() => undefined);
  } catch {
    /* not critical */
  }
}

async function loadNewestBackup(): Promise<unknown | null> {
  try {
    const files = (await fs.readdir(backupDir())).filter((f) => f.startsWith('journal-') && f.endsWith('.json')).sort();
    for (const f of files.reverse()) {
      try {
        return JSON.parse(await fs.readFile(path.join(backupDir(), f), 'utf8'));
      } catch {
        /* try older */
      }
    }
  } catch {
    /* no backups */
  }
  return null;
}

let writing: Promise<void> = Promise.resolve();

/** Writes a file so that after a crash or a power cut it's either the old one or the new one, never half of it. */
export async function writeSafely(file: string, text: string) {
  const tmp = file + '.tmp';
  const f = await fs.open(tmp, 'w');
  try {
    await f.writeFile(text, 'utf8');
    await f.sync();
  } finally {
    await f.close();
  }
  // A virus scanner or a sync tool can hold the file for a moment.
  for (let tries = 5; ; tries--) {
    try {
      return await fs.rename(tmp, file);
    } catch (err) {
      if (tries <= 0) throw err;
      await new Promise((r) => setTimeout(r, 200));
    }
  }
}

/** Atomic save, serialized so writes never interleave. False when it failed (it's in main.log). */
export function saveData(data: unknown): Promise<boolean> {
  const json = JSON.stringify(data);
  const saved = writing.then(async () => {
    try {
      await fs.mkdir(dataDir(), { recursive: true });
      await writeSafely(dataFile(), json);
    } catch (err) {
      log('journal not saved', String((err as Error)?.message ?? err));
      return false;
    }
    await dailyBackup(json).catch((err) => log('backup failed', String(err?.message ?? err)));
    return true;
  });
  writing = saved.then(() => undefined);
  return saved;
}

let lastBackupDay = '';
async function dailyBackup(json: string) {
  const day = new Date().toISOString().slice(0, 10);
  if (day === lastBackupDay) return;
  lastBackupDay = day;
  await fs.mkdir(backupDir(), { recursive: true });
  await fs.writeFile(path.join(backupDir(), `journal-${day}.json`), json, 'utf8');
  const files = (await fs.readdir(backupDir())).filter((f) => f.startsWith('journal-')).sort();
  for (const f of files.slice(0, Math.max(0, files.length - 14))) {
    await fs.unlink(path.join(backupDir(), f)).catch(() => undefined);
  }
}

export function getDataFolder() {
  return dataDir();
}

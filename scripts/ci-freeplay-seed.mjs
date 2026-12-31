// A small journal for scripts/ci-freeplay-check.sh: one running season, from before the app remembered the game's
// folder (1.10.2), by a player the game had reported. The app fills in everything else.
// Usage: node scripts/ci-freeplay-seed.mjs <profile folder> [routines]
//   routines = with two routines, and controller shortcuts (Start = pause, Back = done, RB = open the routines)
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2];
const now = new Date();
const iso = (plus) => {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + plus);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
};
const days = Array.from({ length: 30 }, (_, i) => ({ id: `day-${i}`, date: iso(i - 3), entries: [] }));
const journal = {
  version: 3,
  seasons: [{ id: 'season-1', number: 1, status: 'active', startDate: days[0].date, days, createdAt: now.toISOString() }],
  settings: { updateChecks: false, systemNotifications: false, lastLocalPlayer: { name: 'DemoPlayer', primaryId: 'Epic|fake-me|0' } },
};
if (process.argv[3] === 'routines') {
  const routine = (id, name, minutes) => ({ id, name, createdAt: now.toISOString(), items: [{ id: `${id}-1`, activityId: 'act-freeplay', kind: 'time', minutes }, { id: `${id}-2`, activityId: 'act-freeplay', kind: 'time', minutes: 5 }] });
  journal.routines = [routine('r-short', 'Short warm-up', 10), routine('r-long', 'Long training', 20)];
  Object.assign(journal.settings, { padPause: [9], padFinish: [8], padRoutines: [5], padStyle: 'xbox' });
}
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'journal.json'), JSON.stringify(journal));

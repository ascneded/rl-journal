// 1.63 (owner's wish): ranks are kept with the same average that reaches them, and only looked at when you end the day.
import { describe, expect, it } from 'vitest';
import { addToDay, createDefaultData, createSeason, currentDate, endDay, newEntry } from '../src/renderer/lib/journal';
import { addDays } from '../src/renderer/lib/dates';
import { RANKS, rankAvg, rankNow } from '../src/renderer/lib/ranks';

const START = '2026-03-01';
const day = (n: number) => addDays(START, n - 1);

/** Kami! with 7-day averages of 145 min and 20 ranked games on day 7; day 8 is the current day with `minutes`. */
function kami(minutes: number) {
  const data = createDefaultData();
  const season = createSeason(data, 20, START, 60);
  const act = data.activities.find((a) => a.key === 'ranked-2s')!;
  for (let n = 1; n <= 8; n++) {
    const d = season.days.find((x) => x.date === day(n))!;
    // Day 1 is the long one that falls out of the average on day 8: 145 → 119 when the day starts.
    const min = n === 1 ? 182 : n === 8 ? minutes : n === 2 ? 138 : 139;
    if (min) addToDay(d, { activityId: 'act-freeplay', measure: 'time', minutes: min }, true, { by: 'timer' });
    const e = newEntry({ activityId: act.id, measure: 'amount', amount: 20 });
    e.auto = { source: 'game' };
    for (let i = 0; i < 20; i++) {
      data.matches.push({ id: `${e.id}-${i}`, at: `${day(n)}T12:00:00.000Z`, date: day(n), seasonId: season.id, dayId: d.id, entryId: e.id, activityId: act.id, mode: act.name, result: 'win', source: 'game' });
    }
    d.entries.push(e);
  }
  data.settings.endDayManually = true;
  data.settings.openDay = day(8);
  return data;
}
const now = (data: ReturnType<typeof kami>) => rankNow(data, currentDate(data.settings, day(8)));

describe('keeping a rank with the average that reaches it', () => {
  it('is how every rank that can be lost works', () => {
    for (const r of RANKS) if (r.hold.kind === 'below') expect(r.hold.days).toBe(r.avgDays);
  });

  it('the average falling to 119 when a day starts costs nothing', () => {
    const data = kami(0);
    expect(rankNow(data, day(7)).level).toBe(10);
    expect(Math.floor(rankAvg(now(data).rank!, 7)!)).toBe(119);
    expect(now(data).level).toBe(10);
  });

  it('"End day" drops Kami! under 135, and keeps it from 135', () => {
    const low = kami(111); // 833 + 111 = 944: 134.9 a day
    expect(now(low).level).toBe(10);
    endDay(low, day(8));
    expect(now(low).level).toBe(9);
    const ok = kami(112); // 945: 135 a day
    endDay(ok, day(8));
    expect(now(ok).level).toBe(10);
  });
});

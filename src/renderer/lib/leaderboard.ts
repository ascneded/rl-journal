// 1.43: what the leaderboard gets from the journal, and the order of the board.
import type { AppData, Settings } from '../../shared/model';
import { LB_ACTIVITIES, type LbDay, type LbMvpWin, type LbProfile, type LbRow, type LbSummary } from '../../shared/leaderboard';
import { addDays } from './dates';
import { dayEndMode, dayEndsAt } from './journal';
import { trainingHours } from './profile';
import { realId } from './friends';
import { shownTitle, titleState } from './titles';
import { rankNow, seasonTotals } from './ranks';

/** Your rank and the totals of every day with timed training or tracked ranked games (the same ones the ranks count). */
export function leaderboardSummary(data: AppData, today: string): LbSummary {
  const ranked = new Set(data.activities.filter((a) => a.key?.startsWith('ranked-')).map((a) => a.id));
  const results = new Map<string, { wins: number; losses: number }>();
  for (const m of data.matches) {
    if (m.result === 'unknown') continue;
    const r = results.get(m.entryId) ?? { wins: 0, losses: 0 };
    r[m.result === 'win' ? 'wins' : 'losses'] += 1;
    results.set(m.entryId, r);
  }
  const days = new Map<string, LbDay>();
  for (const s of data.seasons) {
    const add = (date: string) => {
      const d = days.get(date) ?? { date, minutes: 0, games: 0, wins: 0, losses: 0 };
      days.set(date, d);
      return d;
    };
    for (const [date, t] of seasonTotals(data, s)) {
      const d = add(date);
      d.minutes += t.minutes;
      d.games += t.games;
    }
    for (const day of s.days) {
      for (const e of day.entries) {
        const r = ranked.has(e.activityId) ? results.get(e.id) : undefined;
        if (!r) continue;
        const d = add(day.date);
        d.wins += r.wins;
        d.losses += r.losses;
      }
    }
  }
  const out: LbDay[] = [];
  for (const d of days.values()) {
    d.minutes = Math.round(d.minutes);
    d.games = Math.round(d.games);
    d.wins = Math.min(d.wins, d.games);
    d.losses = Math.min(d.losses, d.games - d.wins);
    if (d.minutes || d.games) out.push(d);
  }
  out.sort((a, b) => (a.date < b.date ? -1 : 1));
  const name = data.profile?.name?.trim();
  return { level: rankNow(data, today).level, days: out, ...(name ? { name } : {}), profile: leaderboardProfile(data, today), open: openDay(data.settings, today) };
}

/** 1.52: the day you're on, for the MVP of the day: it's decided once everyone has ended theirs. */
export function openDay(settings: Settings, date: string): NonNullable<LbSummary['open']> {
  const mode = dayEndMode(settings);
  if (mode === 'button') return { date };
  // A day that was reopened after its time stays open until the next time days end.
  const at = mode === 'time' ? dayEndsAt(settings.keptDay === date ? addDays(date, 1) : date, settings.dayEndTime!) : dayEndsAt(date, '00:00');
  return { date, ends: at.getTime() };
}

/** 1.44: what others see on your profile. Sent only while you share it. */
export function leaderboardProfile(data: AppData, today: string): LbProfile {
  const { titles } = titleState(data, today);
  const title = shownTitle(titles, data.profile?.title);
  const board = shownTitle(titles, data.settings.boardTitle);
  const picture = data.profile?.picture;
  return {
    ...(picture ? { picture } : {}),
    ...(title ? { title: { level: title.level, season: title.season } } : {}),
    ...(board ? { boardTitle: { level: board.level, season: board.season } } : {}),
    accounts: data.accounts.filter((a) => a.liveGame).flatMap((a) => a.primaryIds.filter(realId)),
    activities: trainingHours(data)
      .rows.slice(0, LB_ACTIVITIES)
      .map((r) => ({ name: r.name, minutes: Math.round(r.minutes) })),
  };
}

export type LbSort = 'training' | 'rank' | 'games' | 'trainingDay' | 'gamesDay';

/** 1.50: the MVP days that weren't announced yet, oldest first. */
export const newMvpWins = <W extends LbMvpWin>(won: W[], seen: string | undefined) => won.filter((w) => !seen || w.date > seen).sort((a, b) => (a.date < b.date ? -1 : 1));

/** 1.56: the MVP screen to show next, oldest first, with how many times you had been the MVP by then; null when you've seen them all. */
export function nextMvpScreen<W extends LbMvpWin>(wins: { won: W[]; total: number } | null, shown: string | undefined): { win: W; total: number } | null {
  const left = wins ? newMvpWins(wins.won, shown) : [];
  return left.length ? { win: left[0], total: wins!.total - left.length + 1 } : null;
}

export function winRate(r: Pick<LbRow, 'wins' | 'losses'>): number | undefined {
  const n = r.wins + r.losses;
  return n ? r.wins / n : undefined;
}

export function sortBoard(rows: LbRow[], by: LbSort): LbRow[] {
  const value: Record<LbSort, (r: LbRow) => number> = {
    training: (r) => r.hours,
    rank: (r) => r.level,
    games: (r) => r.games,
    trainingDay: (r) => r.weekMinutes,
    gamesDay: (r) => r.weekGames,
  };
  const v = value[by];
  return [...rows].sort((a, b) => v(b) - v(a) || b.hours - a.hours || b.games - a.games || a.name.localeCompare(b.name));
}

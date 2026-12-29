// 1.50 (owner's wish): the reward for the MVP of the day, looking like the "New item" screen but in gold. Waits while
// the rank-up or a title screen is open. Escape = OK.
// 1.56 (owner's wish): it opens when you're in the app, not behind the game, and counts as seen only once you close it.
import { useEffect, useRef, useState } from 'react';
import { Crown } from 'lucide-react';
import { useStore } from '../store';
import { competitionDate, MvpStats } from './DayBoard';
import { newMvpWins, nextMvpScreen } from '../lib/leaderboard';
import type { LbMvpWin, LbWeekWin } from '../../shared/leaderboard';
import { notify } from '../lib/sync';
import { formatLongDate, WEEKDAYS } from '../lib/dates';
import { WeekEmblem, weekSpan } from './WeekBoard';
import { fmtMinutes, fmtNum, plural } from '../lib/format';

/** True a second after you come to the app while something waits (or right then, if you're in it already). */
function useHere(waiting: boolean) {
  const [here, setHere] = useState(false);
  useEffect(() => {
    if (!waiting) return setHere(false);
    let t: ReturnType<typeof setTimeout> | undefined;
    const soon = () => {
      clearTimeout(t);
      t = setTimeout(() => document.hasFocus() && setHere(true), 1000);
    };
    soon();
    window.addEventListener('focus', soon);
    return () => {
      clearTimeout(t);
      window.removeEventListener('focus', soon);
    };
  }, [waiting]);
  return here;
}

export function MvpPopup() {
  const wins = useStore((s) => s.mvpWins);
  const seen = useStore((s) => s.data.settings.mvpShown);
  const busy = useStore((s) => !!s.rankUp || s.titleQueue.length > 0);
  const name = useStore((s) => s.leaderboard.name);
  const next = nextMvpScreen(wins, seen);
  // 1.57: the MVP of the week comes after the days.
  const nextWeek = nextMvpScreen(useStore((s) => s.weekWins), useStore((s) => s.data.settings.weekShown));
  const here = useHere(!!next || !!nextWeek);
  if (!here || busy) return null;
  if (next) return <MvpScreen key={next.win.date} {...next} name={name} onClose={() => useStore.getState().mutate((d) => void (d.settings.mvpShown = next.win.date))} />;
  if (nextWeek) return <WeekScreen key={`week ${nextWeek.win.date}`} {...nextWeek} name={name} onClose={() => useStore.getState().mutate((d) => void (d.settings.weekShown = nextWeek.win.date))} />;
  return null;
}

/** Escape closes it, and OK (`ok`) has the focus. */
function useDialog(onClose: () => void) {
  const ok = useRef<HTMLButtonElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    ok.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close.current();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return { ok };
}

export function MvpScreen({ win, total, name, onClose }: { win: LbMvpWin; total: number; name?: string; onClose: () => void }) {
  const navigate = useStore((s) => s.navigate);
  const { ok } = useDialog(onClose);
  return (
    <div className="rankup-backdrop">
      <div className="title-pop mvp-pop" role="dialog" aria-modal="true" aria-label={`MVP of the day, ${formatLongDate(win.date)}`}>
        <div className="title-pop-kicker">Congratulations!</div>
        <h2 className="title-pop-head">You were the MVP of the day</h2>
        <div className="title-pop-ribbon">{formatLongDate(win.date)}</div>
        <Crown className="mvp-crown" size={92} strokeWidth={1.4} />
        <div className="mvp-pop-name">{name || 'You'}</div>
        <MvpStats x={win} />
        <div className="mvp-pop-points">{fmtNum(win.points)} points</div>
        <p className="mvp-pop-total">{total > 1 ? `You've been the MVP ${plural(total, 'time')} now.` : 'Your first one! A crown now shows next to your name on the leaderboard.'}</p>
        <div className="title-pop-btns">
          <button
            className="rankup-btn"
            onClick={() => {
              onClose();
              navigate({ name: 'leaderboard' });
            }}
          >
            See the leaderboard
          </button>
          <button ref={ok} className="rankup-btn primary" onClick={onClose}>
            OK
          </button>
        </div>
      </div>
    </div>
  );
}

/** 1.57 (owner's wish): the MVP of the week, with a look of its own: a diamond in a laurel wreath, and your seven days as bars. */
export function WeekScreen({ win, total, name, onClose }: { win: LbWeekWin; total: number; name?: string; onClose: () => void }) {
  const navigate = useStore((s) => s.navigate);
  const { ok } = useDialog(onClose);
  const most = Math.max(1, ...win.perDay);
  return (
    <div className="rankup-backdrop">
      <div className="week-pop" role="dialog" aria-modal="true" aria-label={`MVP of the week, ${weekSpan(win.date)}`}>
        <WeekEmblem size={190} />
        <div className="week-pop-kicker">Congratulations!</div>
        <h2 className="week-pop-head">MVP of the week</h2>
        <div className="week-pop-span">{weekSpan(win.date)}</div>
        <div className="mvp-pop-name">{name || 'You'}</div>
        <MvpStats x={win} />
        <div className="week-days">
          {win.perDay.map((p, i) => (
            <div key={WEEKDAYS[i]} className={`week-day ${p && p === most ? 'best' : ''}`}>
              <span className="week-day-n">{p ? fmtNum(p) : ''}</span>
              <i style={{ height: `${Math.max(3, Math.round((p / most) * 74))}px` }} />
              <span>{WEEKDAYS[i]}</span>
            </div>
          ))}
        </div>
        <div className="week-pop-points">
          <b>{fmtNum(win.points)}</b> points
        </div>
        <p className="mvp-pop-total">{total > 1 ? `You've been the MVP of the week ${plural(total, 'time')} now.` : 'Your first one! A diamond now shows next to your name on the leaderboard.'}</p>
        <div className="title-pop-btns">
          <button
            className="rankup-btn"
            onClick={() => {
              onClose();
              navigate({ name: 'leaderboard' });
            }}
          >
            See the leaderboard
          </button>
          <button ref={ok} className="rankup-btn primary" onClick={onClose}>
            OK
          </button>
        </div>
      </div>
    </div>
  );
}

/** Asks at the start, when you come back to the app, soon after you end a day and every 10 minutes whether you were the MVP of a day that's over; each day gets one notification. */
export function MvpWatcher() {
  const joined = useStore((s) => s.leaderboard.state === 'joined');
  // Ending the day reaches the leaderboard a little later (syncRuntime), and can be what decides it.
  const sent = useStore((s) => s.leaderboard.lastSent);
  useEffect(() => {
    if (!joined) return;
    let asked = 0;
    const look = async () => {
      asked = Date.now();
      const [d, w] = await Promise.all([window.rlj.leaderboardToday(competitionDate()), window.rlj.leaderboardWeek(competitionDate())]);
      // Offline (the PC just woke up): coming back to the app asks again.
      if ('error' in d || 'error' in w) asked = 0;
      if (!('error' in w)) {
        useStore.setState({ weekWins: { won: w.won, total: w.total } });
        const { data, mutate } = useStore.getState();
        const fresh = newMvpWins(w.won, data.settings.weekSeen);
        if (fresh.length)
          mutate((j) => {
            j.settings.weekSeen = fresh[fresh.length - 1].date;
            for (const x of fresh)
              notify(j, { kind: 'rank', page: 'leaderboard', title: 'You were the MVP of the week!', body: `${weekSpan(x.date)}: ${fmtMinutes(x.minutes)} of training and ${plural(x.games, 'ranked game')}.` });
          });
      }
      if ('error' in d) return;
      useStore.setState({ mvpWins: { won: d.won, total: d.total } });
      const { data, mutate } = useStore.getState();
      const fresh = newMvpWins(d.won, data.settings.mvpSeen);
      if (!fresh.length) return;
      mutate((j) => {
        j.settings.mvpSeen = fresh[fresh.length - 1].date;
        for (const w of fresh)
          notify(j, { kind: 'rank', page: 'leaderboard', title: 'You were the MVP of the day!', body: `${formatLongDate(w.date)}: ${fmtMinutes(w.minutes)} of training and ${plural(w.games, 'ranked game')}.` });
      });
    };
    const back = () => void (Date.now() - asked > 60_000 && look());
    void look();
    const t = setInterval(() => void look(), 10 * 60_000);
    window.addEventListener('focus', back);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', back);
    };
  }, [joined, sent]);
  return null;
}

// 1.50 (owner's wish): the reward for the MVP of the day, looking like the "New item" screen but in gold. Waits while
// the rank-up or a title screen is open. Escape = OK.
import { useEffect, useRef } from 'react';
import { Crown } from 'lucide-react';
import { useStore } from '../store';
import { competitionDate, MvpStats } from './DayBoard';
import { newMvpWins } from '../lib/leaderboard';
import { notify } from '../lib/sync';
import { formatLongDate } from '../lib/dates';
import { fmtMinutes, fmtNum, plural } from '../lib/format';

export function MvpPopup() {
  const shown = useStore((s) => (s.rankUp || s.titleQueue.length ? null : s.mvpWin));
  const name = useStore((s) => s.leaderboard.name);
  const navigate = useStore((s) => s.navigate);
  const ok = useRef<HTMLButtonElement>(null);
  const close = () => useStore.setState({ mvpWin: null });
  useEffect(() => {
    if (!shown) return;
    ok.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shown]);
  if (!shown) return null;
  const { win, total } = shown;
  return (
    <div className="rankup-backdrop">
      <div className="title-pop mvp-pop" role="dialog" aria-modal="true" aria-label={`MVP of the day, ${formatLongDate(win.date)}`}>
        <div className="title-pop-kicker">Best day of all</div>
        <h2 className="title-pop-head">MVP of the day</h2>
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
              close();
              navigate({ name: 'leaderboard' });
            }}
          >
            See the leaderboard
          </button>
          <button ref={ok} className="rankup-btn primary" onClick={close}>
            OK
          </button>
        </div>
      </div>
    </div>
  );
}

/** Asks at the start, soon after you end a day and every 10 minutes whether you were the MVP of a day that's over; each day is announced once. */
export function MvpWatcher() {
  const joined = useStore((s) => s.leaderboard.state === 'joined');
  // Ending the day reaches the leaderboard a little later (syncRuntime), and can be what decides it.
  const sent = useStore((s) => s.leaderboard.lastSent);
  useEffect(() => {
    if (!joined) return;
    const look = async () => {
      const d = await window.rlj.leaderboardToday(competitionDate());
      if ('error' in d) return;
      const { data, mutate } = useStore.getState();
      const fresh = newMvpWins(d.won, data.settings.mvpSeen);
      if (!fresh.length) return;
      mutate((j) => {
        j.settings.mvpSeen = fresh[fresh.length - 1].date;
        for (const w of fresh)
          notify(j, { kind: 'rank', page: 'leaderboard', title: 'You were the MVP of the day!', body: `${formatLongDate(w.date)}: ${fmtMinutes(w.minutes)} of training and ${plural(w.games, 'ranked game')}.` });
      });
      useStore.setState({ mvpWin: { win: fresh[fresh.length - 1], total: d.total } });
    };
    void look();
    const t = setInterval(() => void look(), 10 * 60_000);
    return () => clearInterval(t);
  }, [joined, sent]);
  return null;
}

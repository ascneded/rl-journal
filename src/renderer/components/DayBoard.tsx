// 1.50 (owner's wish): the leaderboard's Day section. Who has the best day so far, and the MVP of the day before.
import { useEffect, useState } from 'react';
import { Crown, Dumbbell, Gamepad2, Trophy } from 'lucide-react';
import { useStore } from '../store';
import { LB_GAME_POINTS, LB_MVP_FROM, mvpDeadline, type LbDayRow, type LbMvp, type LbToday } from '../../shared/leaderboard';
import { currentDate } from '../lib/journal';
import { formatDate, todayISO } from '../lib/dates';
import { fmtMinutes, fmtNum, plural } from '../lib/format';
import { PlayerCell, RankCell } from './LeaderboardCells';
import { EmptyState } from './ui';

/** The day you're competing on: today, or yesterday while you haven't ended it after midnight. */
export function competitionDate() {
  const today = todayISO();
  const open = currentDate(useStore.getState().data.settings, today);
  return open < today ? open : today;
}

export function DayBoard({ turn, onOpen }: { turn: number; onOpen: (name: string) => void }) {
  const lastSent = useStore((s) => s.leaderboard.lastSent);
  const openDay = useStore((s) => s.data.settings.openDay);
  const [day, setDay] = useState<LbToday | null>(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  // The others keep playing: look again every minute.
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 60_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    let old = false;
    void window.rlj.leaderboardToday(competitionDate()).then((d) => {
      if (old) return;
      if ('error' in d) setError(d.error);
      else {
        setError('');
        setDay(d);
      }
    });
    return () => {
      old = true;
    };
  }, [turn, tick, lastSent, openDay]);
  return (
    <>
      {error && <div className="card small lb-error">{error}</div>}
      {day ? <DayView day={day} onOpen={onOpen} /> : !error && <EmptyState icon={<Trophy size={26} />} title="Loading the day…" />}
    </>
  );
}

/** "Waiting for you, Sam and 2 others to end the day" */
export function waitingText(waiting: NonNullable<LbMvp['waiting']>): string {
  const names = waiting.map((w) => (w.me ? 'you' : w.name));
  const rest = names.length > 4 ? names.splice(3).length : 0;
  const all = rest ? [...names, plural(rest, 'other')] : names;
  return all.length ? `Not final yet: waiting for ${all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}` : all[0]} to end the day` : 'Not final yet';
}

export function DayView({ day, onOpen }: { day: LbToday; onOpen: (name: string) => void }) {
  const best = day.rows.find((r) => r.points > 0);
  const most = (k: 'minutes' | 'games') => Math.max(...day.rows.map((r) => r[k]));
  const top = { minutes: most('minutes'), games: most('games') };
  return (
    <>
      <div className="mvp-cards">
        {best ? (
          <MvpCard kicker="Best day so far" x={best} live />
        ) : (
          <div className="card mvp-card empty">
            <Crown size={30} />
            <div>
              <div className="mvp-kicker">Best day so far</div>
              <div className="muted small">Nobody has trained or played ranked yet. Be the first!</div>
            </div>
          </div>
        )}
        {day.last ? (
          <MvpCard kicker={`MVP of ${formatDate(day.last.date)}`} x={day.last} note={day.last.final ? undefined : waitingText(day.last.waiting ?? [])} />
        ) : (
          <div className="card mvp-card empty">
            <Crown size={30} />
            <div>
              <div className="mvp-kicker">MVP of the day before</div>
              <div className="muted small">{day.date <= LB_MVP_FROM ? 'The first MVP is decided after today.' : 'Nobody played that day.'}</div>
            </div>
          </div>
        )}
      </div>
      <div className="card lb-card">
        <table className="lb-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Player</th>
              <th>Rank</th>
              <th className="num">Training today</th>
              <th className="num">Ranked games today</th>
              <th className="num">Points</th>
            </tr>
          </thead>
          <tbody>
            {day.rows.map((r, i) => (
              <tr key={r.name} className={r.me ? 'me' : ''}>
                <td className={`lb-place p${r.points ? i + 1 : 0}`}>{r.points ? i + 1 : '–'}</td>
                <PlayerCell r={r} onOpen={onOpen} />
                <RankCell level={r.level} />
                <td className={`num ${r.minutes && r.minutes === top.minutes ? 'lb-most' : ''}`}>{fmtMinutes(r.minutes)}</td>
                <td className={`num ${r.games && r.games === top.games ? 'lb-most' : ''}`}>{fmtNum(r.games)}</td>
                <td className="num lb-points">{fmtNum(r.points)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="muted small lb-note">
        {`1 point for every minute of timed training, ${LB_GAME_POINTS} for every ranked game. Gold = the most of the day. The MVP is decided once everyone has ended their day, at ${new Date(mvpDeadline(day.date)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} the next morning at the latest.`}
        {day.total > 0 && ` You've been the MVP ${plural(day.total, 'time')}.`}
      </div>
    </>
  );
}

function MvpCard({ kicker, x, live, note }: { kicker: string; x: LbDayRow | LbMvp; live?: boolean; note?: string }) {
  return (
    <div className={`card mvp-card ${live ? 'live' : 'won'}`}>
      <Crown size={34} />
      <div className="mvp-who">
        <div className="mvp-kicker">{kicker}</div>
        <div className="mvp-name">
          {x.name}
          {x.me && <span className="muted small"> (you)</span>}
        </div>
        <MvpStats x={x} />
        {note && <div className="muted small">{note}</div>}
      </div>
      <div className="mvp-points">
        <b>{fmtNum(x.points)}</b>
        <span className="muted small">points</span>
      </div>
    </div>
  );
}

export function MvpStats({ x }: { x: { minutes: number; games: number } }) {
  return (
    <div className="mvp-stats">
      <span>
        <Dumbbell size={14} /> {fmtMinutes(x.minutes)} training
      </span>
      <span>
        <Gamepad2 size={14} /> {plural(x.games, 'ranked game')}
      </span>
    </div>
  );
}

// 1.57 (owner's wish): the leaderboard's Week section: the strongest week so far and the MVP of the week before. Same
// points as the day, but its own look: a diamond in a laurel wreath instead of the crown (`--wk` / `--wk2` in styles.css).
import { useEffect, useId, useState } from 'react';
import { Trophy } from 'lucide-react';
import { useStore } from '../store';
import { LB_GAME_POINTS, LB_WEEK_FROM, lbAddDays, mvpDeadline, type LbWeek, type LbWeekRow } from '../../shared/leaderboard';
import { formatDate } from '../lib/dates';
import { fmtMinutes, fmtNum, plural } from '../lib/format';
import { competitionDate, MvpStats } from './DayBoard';
import { PlayerCell, RankCell } from './LeaderboardCells';
import { EmptyState } from './ui';

/** "Dec 28 – Jan 3" */
export const weekSpan = (monday: string) => `${formatDate(monday)} – ${formatDate(lbAddDays(monday, 6))}`;

const LEAVES = [[-64, 36, -22], [-72, 14, -8], [-73, -9, 8], [-67, -31, 24], [-55, -50, 42]];

/** Our own drawing: a cut diamond with a small crown, in a laurel wreath with seven lights for the days. */
export function WeekEmblem({ size }: { size: number }) {
  const id = useId();
  const wreath = LEAVES.map(([x, y, turn]) => (
    <g key={y} transform={`translate(${x} ${y}) rotate(${turn})`}>
      <path d="M0 13 C-11 4 -10 -9 0 -17 C8 -8 9 4 0 13Z" fill={`url(#${id}g)`} />
      <path d="M9 13 C10 4 17 -2 24 -4 C23 5 18 12 9 13Z" fill="var(--wk2)" opacity="0.7" />
    </g>
  ));
  return (
    <svg className="week-emblem" width={size} height={size} viewBox="-100 -100 200 200" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" />
          <stop offset="0.45" stopColor="var(--wk)" />
          <stop offset="1" stopColor="var(--wk2)" />
        </linearGradient>
      </defs>
      <path d="M-58 50 C-34 74 34 74 58 50" fill="none" stroke="var(--wk2)" strokeWidth="4" strokeLinecap="round" />
      {wreath}
      <g transform="scale(-1 1)">{wreath}</g>
      <path d="M-24 -58 L-29 -84 L-12 -71 L0 -91 L12 -71 L29 -84 L24 -58Z" fill={`url(#${id}g)`} />
      <g strokeLinejoin="round" stroke="#fff" strokeOpacity="0.55" strokeWidth="1.5">
        <path d="M-28 -46 H28 L48 -18 L0 46 L-48 -18Z" fill="var(--wk)" />
        <path d="M-28 -46 L-19 -18 H-48Z M28 -46 L48 -18 H19Z" fill="var(--wk2)" />
        <path d="M-28 -46 H28 L19 -18 H-19Z" fill="#fff" fillOpacity="0.62" />
        <path d="M-19 -18 L0 46 L-48 -18Z" fill="#fff" fillOpacity="0.22" />
        <path d="M19 -18 L0 46 L48 -18Z" fill="#000" fillOpacity="0.28" />
      </g>
      {[-3, -2, -1, 0, 1, 2, 3].map((i) => (
        <circle key={i} cx={i * 14} cy={82 - i * i * 1.6} r="4" fill={`url(#${id}g)`} />
      ))}
    </svg>
  );
}

export function WeekBoard({ turn, onOpen }: { turn: number; onOpen: (name: string) => void }) {
  const lastSent = useStore((s) => s.leaderboard.lastSent);
  const openDay = useStore((s) => s.data.settings.openDay);
  const [week, setWeek] = useState<LbWeek | null>(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 60_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    let old = false;
    void window.rlj.leaderboardWeek(competitionDate()).then((w) => {
      if (old) return;
      if ('error' in w) setError(w.error);
      else {
        setError('');
        setWeek(w);
      }
    });
    return () => {
      old = true;
    };
  }, [turn, tick, lastSent, openDay]);
  return (
    <>
      {error && <div className="card small lb-error">{error}</div>}
      {week ? <WeekView week={week} onOpen={onOpen} /> : !error && <EmptyState icon={<Trophy size={26} />} title="Loading the week…" />}
    </>
  );
}

export function WeekView({ week, onOpen }: { week: LbWeek; onOpen: (name: string) => void }) {
  const best = week.rows.find((r) => r.points > 0);
  const most = (k: 'minutes' | 'games') => Math.max(...week.rows.map((r) => r[k]));
  const top = { minutes: most('minutes'), games: most('games') };
  const { last } = week;
  const end = new Date(mvpDeadline(lbAddDays(week.date, 6)));
  return (
    <>
      <div className="mvp-cards">
        {best ? <WeekCard kicker={`Strongest week so far · ${weekSpan(week.date)}`} x={best} /> : <NoCard kicker="Strongest week so far" text="Nobody has trained or played ranked this week yet. Be the first!" />}
        {last ? (
          <WeekCard kicker={`MVP of the week · ${weekSpan(last.date)}`} x={last} won note={last.final ? undefined : 'Not final yet: waiting for everyone to end their Sunday'} />
        ) : (
          <NoCard kicker="MVP of the week before" text={week.date <= LB_WEEK_FROM ? 'The first MVP of the week is decided when this week is over.' : 'Nobody played that week.'} />
        )}
      </div>
      <div className="card lb-card">
        <table className="lb-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Player</th>
              <th>Rank</th>
              <th className="num">Active days</th>
              <th className="num">Training this week</th>
              <th className="num">Ranked games this week</th>
              <th className="num">Points</th>
            </tr>
          </thead>
          <tbody>
            {week.rows.map((r, i) => (
              <tr key={r.name} className={r.me ? 'me' : ''}>
                <td className={`lb-place p${r.points ? i + 1 : 0}`}>{r.points ? i + 1 : '–'}</td>
                <PlayerCell r={r} onOpen={onOpen} />
                <RankCell level={r.level} />
                <td className="num">{r.days} / 7</td>
                <td className={`num ${r.minutes && r.minutes === top.minutes ? 'wk-most' : ''}`}>{fmtMinutes(r.minutes)}</td>
                <td className={`num ${r.games && r.games === top.games ? 'wk-most' : ''}`}>{fmtNum(r.games)}</td>
                <td className="num lb-points">{fmtNum(r.points)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="muted small lb-note">
        {`The week runs from Monday to Sunday. 1 point for every minute of timed training, ${LB_GAME_POINTS} for every ranked game. The MVP of the week is decided once everyone has ended their Sunday, on ${end.toLocaleDateString(undefined, { weekday: 'long' })} at ${end.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} at the latest.`}
        {week.total > 0 && ` You've been the MVP of the week ${plural(week.total, 'time')}.`}
      </div>
    </>
  );
}

function NoCard({ kicker, text }: { kicker: string; text: string }) {
  return (
    <div className="card mvp-card week empty">
      <WeekEmblem size={52} />
      <div>
        <div className="mvp-kicker">{kicker}</div>
        <div className="muted small">{text}</div>
      </div>
    </div>
  );
}

function WeekCard({ kicker, x, won, note }: { kicker: string; x: Pick<LbWeekRow, 'name' | 'me' | 'minutes' | 'games' | 'points'>; won?: boolean; note?: string }) {
  return (
    <div className={`card mvp-card week ${won ? 'won' : 'live'}`}>
      <WeekEmblem size={64} />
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

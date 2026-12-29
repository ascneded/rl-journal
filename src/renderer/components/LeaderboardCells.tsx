// The player and rank columns every section of the leaderboard has (1.50: with a crown for MVP days).
import { Crown, Gem } from 'lucide-react';
import { rankDef } from '../lib/ranks';
import { plural } from '../lib/format';
import { RankEmblem } from './RankEmblem';

export function MvpCount({ n }: { n?: number }) {
  if (!n) return null;
  const label = `MVP of the day ${plural(n, 'time')}`;
  return (
    <span className="mvp-count" title={label} aria-label={label}>
      <Crown size={13} /> {n}
    </span>
  );
}

/** 1.57: the diamond for MVP of the week, next to the crown for the days. */
export function WeekCount({ n }: { n?: number }) {
  if (!n) return null;
  const label = `MVP of the week ${plural(n, 'time')}`;
  return (
    <span className="mvp-count week" title={label} aria-label={label}>
      <Gem size={13} /> {n}
    </span>
  );
}

export function PlayerCell({ r, onOpen }: { r: { name: string; me: boolean; mvps?: number; weeks?: number }; onOpen: (name: string) => void }) {
  return (
    <td className="lb-name">
      <button className="lb-open" onClick={() => onOpen(r.name)} title={`Open ${r.name}'s profile`}>
        {r.name}
      </button>
      {r.me && <span className="muted small"> (you)</span>}
      <WeekCount n={r.weeks} />
      <MvpCount n={r.mvps} />
    </td>
  );
}

export function RankCell({ level }: { level: number }) {
  const def = rankDef(level);
  return (
    <td>
      <span className="lb-rank" style={{ color: def.colors[0] }}>
        <RankEmblem level={def.level} size={26} title={def.name} /> {def.name}
      </span>
    </td>
  );
}

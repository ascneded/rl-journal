// The player and rank columns every section of the leaderboard has (1.50: with a crown for MVP days).
import { useMemo } from 'react';
import { Crown, Gem } from 'lucide-react';
import type { LbTitle } from '../../shared/leaderboard';
import { useStore } from '../store';
import { currentDate } from '../lib/journal';
import { todayISO } from '../lib/dates';
import { shownTitle, titleState, titleText } from '../lib/titles';
import { rankDef } from '../lib/ranks';
import { plural } from '../lib/format';
import { RankEmblem } from './RankEmblem';
import { TitleText } from './PlayerTitle';

/** The titles you earned, and the one you chose to show on the leaderboard (none unless you picked one). */
export function useMyTitles(on = true) {
  const data = useStore((s) => s.data);
  return useMemo(() => {
    const titles = on ? titleState(data, currentDate(data.settings, todayISO())).titles : [];
    return { titles, shown: shownTitle(titles, data.settings.boardTitle) };
  }, [data, on]);
}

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

export function PlayerCell({ r, onOpen }: { r: { name: string; me: boolean; mvps?: number; weeks?: number; title?: LbTitle }; onOpen: (name: string) => void }) {
  // Your own comes straight from the journal, so a change shows at once (the others get it a moment later).
  const share = useStore((s) => s.leaderboard.share);
  const mine = useMyTitles(r.me);
  const title = r.me ? (share ? mine.shown : undefined) : r.title;
  return (
    <td className="lb-name">
      <button className="lb-open" onClick={() => onOpen(r.name)} title={`Open ${r.name}'s profile`}>
        {r.name}
      </button>
      {r.me && <span className="muted small"> (you)</span>}
      <WeekCount n={r.weeks} />
      <MvpCount n={r.mvps} />
      {title && (
        <div className="lb-title">
          <TitleText level={title.level} text={titleText(title.season, title.level)} />
        </div>
      )}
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

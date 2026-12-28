// 1.55: on the seasons page and on a day: games Rocket League says you played that aren't in the journal.
import { TriangleAlert } from 'lucide-react';
import { useStore } from '../store';

export function MissingBanner({ date }: { date?: string }) {
  const report = useStore((s) => s.games);
  const matches = useStore((s) => s.data.matches);
  const leftOut = useStore((s) => s.data.gamesLeftOut);
  const navigate = useStore((s) => s.navigate);
  if (!report?.missing.length) return null;
  const have = new Set(matches.map((m) => m.guid?.toUpperCase()));
  const n = report.missing.filter((m) => !have.has(m.guid) && !leftOut?.includes(m.guid) && (!date || m.date === date)).length;
  if (!n) return null;
  return (
    <div className="callout warn missing-banner">
      <TriangleAlert size={16} />
      <div style={{ flex: 1 }}>
        {n} game{n === 1 ? '' : 's'} you played {date ? 'on this day ' : ''}
        {n === 1 ? 'isn’t' : 'aren’t'} in your journal.
      </div>
      <button className="btn small" onClick={() => navigate({ name: 'games' })}>
        See {n === 1 ? 'it' : 'them'}
      </button>
    </div>
  );
}

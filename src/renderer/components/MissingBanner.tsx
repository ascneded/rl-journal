// 1.55: on the seasons page and on a day: games you played that aren't in the journal, or that need a result.
import { TriangleAlert } from 'lucide-react';
import { useStore } from '../store';
import { askWhoWon } from '../lib/missing';

/** Games older than this without a result aren't mentioned any more (they stay on the Missing games page). */
const ASK_DAYS = 14;

export function MissingBanner({ date }: { date?: string }) {
  const report = useStore((s) => s.games);
  const data = useStore((s) => s.data);
  const navigate = useStore((s) => s.navigate);
  const have = new Set(data.matches.map((m) => m.guid?.toUpperCase()));
  const n = (report?.missing ?? []).filter((m) => !have.has(m.guid) && !data.gamesLeftOut?.includes(m.guid) && (!date || m.date === date)).length;
  // (On its day, a game without a result has the buttons itself.)
  const ask = date ? 0 : data.matches.filter((m) => askWhoWon(data, m) && Date.now() - Date.parse(m.at) < ASK_DAYS * 86_400_000).length;
  if (!n && !ask) return null;
  return (
    <div className="callout warn missing-banner">
      <TriangleAlert size={16} />
      <div style={{ flex: 1 }}>
        {n > 0 && `${n} game${n === 1 ? '' : 's'} you played ${date ? 'on this day ' : ''}${n === 1 ? 'isn’t' : 'aren’t'} in your journal. `}
        {ask > 0 && `${ask} game${ask === 1 ? ' has' : 's have'} no result yet: who won?`}
      </div>
      <button className="btn small" onClick={() => navigate({ name: 'games' })}>
        {n ? `See ${n + ask === 1 ? 'it' : 'them'}` : 'Choose'}
      </button>
    </div>
  );
}

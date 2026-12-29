// 1.51: every update so far and, in short, what it changed.
import { useEffect, useMemo, useState } from 'react';
import { Segmented } from '../components/ui';
import { compareVersions, UPDATES, type Update } from '../lib/changelog';
import { formatDate } from '../lib/dates';

type Which = 'all' | 'newpath' | 'classic';

export function UpdatesPage() {
  const [version, setVersion] = useState('');
  const [which, setWhich] = useState<Which>('all');
  useEffect(() => {
    window.rlj.version().then(setVersion);
  }, []);
  return <UpdatesList version={version} which={which} onWhich={setWhich} />;
}

export function UpdatesList({ version, which, onWhich }: { version: string; which: Which; onWhich: (w: Which) => void }) {
  // Not the ones after this version (a test build can have their notes already).
  const all = useMemo(() => UPDATES.filter((u) => !version || compareVersions(u.version, version) <= 0), [version]);
  const list = all.filter((u) => which === 'all' || !u.app || u.app === which);
  // One heading per day (updates without a date are on their own).
  const days: { date?: string; updates: Update[] }[] = [];
  for (const u of list) {
    const last = days[days.length - 1];
    if (last && last.date === u.date) last.updates.push(u);
    else days.push({ date: u.date, updates: [u] });
  }
  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Updates</h1>
          <div className="subtitle">
            {all.length} updates since {formatDate(all[all.length - 1].date!, { month: 'long', day: 'numeric', year: 'numeric' })}, the newest first.
          </div>
        </div>
        <div className="actions">
          <Segmented
            value={which}
            onChange={onWhich}
            options={[
              { value: 'all', label: 'All' },
              { value: 'newpath', label: 'NewPath' },
              { value: 'classic', label: 'RL Journal' },
            ]}
          />
        </div>
      </div>
      {which === 'all' && <p className="muted small upd-about">From December 9 to 27 there were two apps, RL Journal and RL Journal NewPath, each with its own version numbers. Since 1.49.0 they’re one.</p>}
      {days.map((d, i) => (
        <section key={i} className="upd-day">
          <div className="upd-date">{d.date ? formatDate(d.date, { month: 'short', day: 'numeric', year: 'numeric' }) : ''}</div>
          <div className="card upd-card">
            {d.updates.map((u) => (
              <div key={`${u.app ?? ''}${u.version}`} className="upd-row">
                <div className="upd-version">
                  <b>{u.version}</b>
                  {u.by && <span className={`upd-by ${u.by.toLowerCase()}`}>by {u.by}</span>}
                  {!u.app && u.version === version && <span className="badge blue">You have this</span>}
                  {which === 'all' && u.app && <span className="muted tiny">{u.app === 'newpath' ? 'NewPath' : 'RL Journal'}</span>}
                </div>
                <ul>
                  {u.changes.map((c, j) => (
                    <li key={j}>{c}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

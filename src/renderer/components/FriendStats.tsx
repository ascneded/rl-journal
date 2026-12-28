// 1.52: your own numbers with a friend, at the end of their profile.
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { ChevronDown, Swords, Users } from 'lucide-react';
import { useStore } from '../store';
import type { Friend, Platform } from '../../shared/model';
import { rate, together, type ByKind, type Duels, type GameKind, type Tally } from '../lib/together';
import { formatDate } from '../lib/dates';
import { fmtNum, fmtPct, plural } from '../lib/format';

const PLATFORM: Record<Platform, string> = { epic: 'Epic', steam: 'Steam', psn: 'PlayStation', xbl: 'Xbox', switch: 'Switch', other: '' };
const KIND: Record<GameKind, string> = { ranked: 'Ranked', casual: 'Casual', private: 'Private' };
const score = (t: Tally) => `${fmtNum(t.wins)} – ${fmtNum(t.losses)}`;

export function FriendStats({ friend }: { friend: Friend }) {
  const data = useStore((s) => s.data);
  const t = useMemo(() => together(data, friend), [data, friend]);
  const { duels, better } = t;
  const tiles: [value: string, label: string, sub?: string][] = [];
  if (t.games) tiles.push([fmtNum(t.games), t.games === 1 ? 'Game together' : 'Games together', t.first && `since ${formatDate(t.first)}`]);
  if (t.mates.games) {
    tiles.push([score(t.mates), 'As teammates', winText(t.mates)]);
    if (t.bestStreak > 1) tiles.push([`${fmtNum(t.bestStreak)} wins`, 'Best streak as teammates', 'in a row']);
  }
  if (t.against.games) tiles.push([score(t.against), 'Against each other, online', winText(t.against)]);

  const facts: ReactNode[] = [];
  if (better) {
    const diff = Math.round(better.together * 100) - Math.round(better.without * 100);
    facts.push(
      <>
        You win <b>{fmtPct(better.together)}</b> with {friend.name} on your team
        {diff ? `, ${Math.abs(diff)} points ${diff > 0 ? 'more' : 'less'} than without them in the same modes` : ', the same as without them'}.
      </>,
    );
  }
  if (t.topMode && t.topMode.games > 1)
    facts.push(
      <>
        Played most: <b>{t.topMode.mode}</b> ({plural(t.topMode.games, 'game')}).
      </>,
    );
  if (t.bestDay && t.bestDay.games > 1)
    facts.push(
      <>
        Biggest day: <b>{plural(t.bestDay.games, 'game')}</b> on {formatDate(t.bestDay.date)}.
      </>,
    );

  return (
    <>
      <div className="section-title">
        <h2>
          <Users size={14} /> You and {friend.name}
        </h2>
        {t.last && <span className="muted small">Last game: {formatDate(t.last)}</span>}
      </div>
      {!t.games && !duels ? (
        <div className="card muted small">No games together found yet. New ones show up here by themselves. Older ones are found once {friend.name}'s app is version 1.53 or newer too: they need to be in both your journals.</div>
      ) : (
        <>
          {tiles.length > 0 && (
            <div className="grid auto profile-tiles">
              {tiles.map(([value, label, sub]) => (
                <div key={label} className="card profile-tile">
                  <div className="pt-value">{value}</div>
                  <div className="muted small">{label}</div>
                  {sub && <div className="muted tiny">{sub}</div>}
                </div>
              ))}
            </div>
          )}
          {t.games > 0 && <Accounts name={friend.name} all={t.all} accounts={t.accounts} />}
          {duels && <DuelCard d={duels} name={friend.name} />}
          {facts.length > 0 && (
            <ul className="card fs-facts small">
              {facts.map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}

/** Not for a game or two: "100% won" says nothing then. */
const winText = (t: Tally) => (t.wins + t.losses < 3 ? undefined : `${fmtPct(rate(t))} won`);

function DuelCard({ d, name }: { d: Duels; name: string }) {
  const lead = d.wins === d.losses ? 'All square' : d.wins > d.losses ? `You lead by ${fmtNum(d.wins - d.losses)}` : `${name} leads by ${fmtNum(d.losses - d.wins)}`;
  const more = [
    lead,
    d.streak && d.streak.count > 1 && `${d.streak.count} ${d.streak.result === 'win' ? 'wins' : 'losses'} in a row`,
    d.goalsFor + d.goalsAgainst > 0 && `goals ${fmtNum(d.goalsFor)} – ${fmtNum(d.goalsAgainst)}`,
    d.byHand > 0 && `${fmtNum(d.byHand)} counted by hand`,
  ].filter(Boolean);
  return (
    <div className="card fs-duel">
      <Swords size={26} />
      <div className="fs-duel-text">
        <b>Private 1v1s</b>
        <span className="muted small">{more.join(' · ')}</span>
      </div>
      {d.last.length > 1 && (
        <span className="fs-last" title="Your latest 1v1s, the newest on the right" aria-label={`Latest: ${d.last.join(', ')}`}>
          {d.last.map((r, i) => (
            <i key={i} className={r}>
              {r === 'win' ? 'W' : 'L'}
            </i>
          ))}
        </span>
      )}
      <span className="friend-score" title="Your wins – losses">
        <span className="up">{fmtNum(d.wins)}</span>
        <span className="muted">–</span>
        <span className="down">{fmtNum(d.losses)}</span>
      </span>
    </div>
  );
}

/** Ranked and casual apart, and per account when it's opened. */
function Accounts({ name, all, accounts }: { name: string; all: ByKind; accounts: ReturnType<typeof together>['accounts'] }) {
  const [open, setOpen] = useState(false);
  const shown = (Object.keys(KIND) as GameKind[]).filter((k) => k !== 'private' || all.private.games);
  const cells = (x: ByKind) =>
    shown.map((k) => (
      <td key={k} className="num">
        {x[k].games ? (
          <>
            <b>{fmtNum(x[k].games)}</b> <span className="muted small">{score(x[k])}</span>
          </>
        ) : (
          <span className="muted">–</span>
        )}
      </td>
    ));
  return (
    <div className="card lb-card fs-accounts">
      <table className="lb-table">
        <thead>
          <tr>
            <th>
              <button className="crumb-btn fs-open" aria-expanded={open} onClick={() => setOpen(!open)}>
                <ChevronDown size={14} className={`chev ${open ? 'open' : ''}`} /> {open ? 'Hide accounts' : 'Show by account'}
              </button>
            </th>
            {shown.map((k) => (
              <th key={k} className="num">
                {KIND[k]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <b>All accounts</b>
            </td>
            {cells(all)}
          </tr>
          {open &&
            accounts.map((a) => (
              <Fragment key={a.key}>
                <tr className="fs-their">
                  <td>
                    <b>{a.name ?? (a.unseen ? `Account ${a.unseen}` : 'Account not known')}</b>{' '}
                    <span className="muted small">{a.unseen ? 'gets its name when you next play together on it' : a.id ? [`${name}'s`, PLATFORM[a.platform]].filter(Boolean).join(' · ') : 'you chose them by hand'}</span>
                  </td>
                  {cells(a.all)}
                </tr>
                {a.mine.map((m) => (
                  <tr key={m.account?.id ?? 'other'} className="fs-mine">
                    <td>
                      <span className="acct-dot" style={{ background: m.account?.color ?? 'var(--muted)' }} /> {m.account ? `with your ${m.account.label}` : 'with another account of yours'}
                    </td>
                    {cells(m.all)}
                  </tr>
                ))}
              </Fragment>
            ))}
        </tbody>
      </table>
    </div>
  );
}

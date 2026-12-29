// 1.43 (owner's wish): the shared leaderboard. Joining is a choice; until then nothing is sent or shown.
import { useCallback, useEffect, useState } from 'react';
import { Award, Eye, EyeOff, Lock, LogOut, RefreshCw, Trash2, Trophy } from 'lucide-react';
import { useStore } from '../store';
import { currentSeason, seasonCalendar } from '../../shared/rlSeasons';
import { PROFILE_NAME_MAX } from '../../shared/model';
import { LB_FROM, type LbRow } from '../../shared/leaderboard';
import { sortBoard, type LbSort } from '../lib/leaderboard';
import { formatLongDate, relativeTime, todayISO } from '../lib/dates';
import { fmtMinutes, fmtNum } from '../lib/format';
import { DayBoard } from '../components/DayBoard';
import { WeekBoard } from '../components/WeekBoard';
import { PlayerCell, RankCell, useMyTitles } from '../components/LeaderboardCells';
import { confirmDialog, EmptyState } from '../components/ui';

const SORTS: [LbSort, string][] = [
  ['trainingDay', 'Training a day'],
  ['gamesDay', 'Games a day'],
  ['training', 'Total training'],
  ['games', 'Total games'],
  ['rank', 'Rank'],
];
type Section = 'day' | 'week' | 'season' | 'all';

export function LeaderboardPage() {
  const status = useStore((s) => s.leaderboard);
  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Leaderboard</h1>
          <div className="subtitle">
            <Trophy size={15} /> Everyone who joined, from the same training and ranked games your rank counts
          </div>
        </div>
      </div>
      {status.error && <div className="card small lb-error" role="alert">{status.error}</div>}
      {status.state === 'joined' ? <Joined /> : <Join />}
    </div>
  );
}

function Join() {
  const status = useStore((s) => s.leaderboard);
  const profileName = useStore((s) => s.data.profile?.name) ?? '';
  const mutate = useStore((s) => s.mutate);
  const [draft, setDraft] = useState(profileName);
  const busy = status.state === 'signingIn';
  // Your journal name is used. Only without one, or when somebody else has it, you type one here (it's your profile's name too).
  const ask = !profileName || status.state === 'needsName';
  const name = (ask ? draft : profileName).trim();
  return (
    <div className="card lb-join">
      <h2>Join the leaderboard</h2>
      <p>
        Everyone on it sees your name, your rank, your training hours, your ranked games, your averages a day, a ranked title if you choose to show one, and how much you trained and played today and this week. They can also open your profile, with your wins and losses, your picture, your title
        and the activities you trained most, and add you as a friend. You can hide your profile after joining.
      </p>
      <p className="muted small">
        <Lock size={13} /> Your notes, routines and friends list never leave this PC. Your Rocket League accounts are connected as scrambled codes: when another connected
        player has a game with one of them, their app shows your RL Journal name. The accounts in your games are checked the same way and aren't kept. Your games are sent as
        scrambled codes with the team you were on, so you and your friends find the games that are in both your journals. Discord is only used to know it's you: the
        leaderboard keeps your Discord ID (never your e-mail address), and other players don't see it. You can leave and delete everything at any time.
      </p>
      <form
        className="row"
        style={{ gap: 8 }}
        onSubmit={(e) => {
          e.preventDefault();
          if (name !== profileName) mutate((d) => void (d.profile = { ...(d.profile ?? {}), name }));
          void window.rlj.leaderboardJoin(name);
        }}
      >
        {ask ? (
          <input className="input" style={{ width: 240 }} value={draft} maxLength={PROFILE_NAME_MAX} disabled={busy} placeholder="Your name" aria-label="Your name" onChange={(e) => setDraft(e.target.value)} />
        ) : (
          <span>
            You join as <b>{profileName}</b>
          </span>
        )}
        <button type="submit" className="btn primary" disabled={busy || !name}>
          {status.state === 'needsName' ? 'Use this name' : 'Join with Discord'}
        </button>
        {busy && (
          <button type="button" className="btn ghost" onClick={() => void window.rlj.leaderboardCancel()}>
            Cancel
          </button>
        )}
      </form>
      {busy ? (
        <p className="muted small">Finish signing in on the page that opened in your browser.</p>
      ) : (
        <p className="muted small">{ask ? 'This is also the name on your Profile page.' : 'The name comes from your Profile page. Change it there and it changes here too.'}</p>
      )}
    </div>
  );
}

function Joined() {
  const status = useStore((s) => s.leaderboard);
  const navigate = useStore((s) => s.navigate);
  const extra = useStore((s) => s.data.settings.rlSeasons);
  const [section, setSection] = useState<Section>('season');
  const [sort, setSort] = useState<LbSort>('trainingDay');
  const [rows, setRows] = useState<LbRow[] | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const now = currentSeason(seasonCalendar(extra), todayISO());

  const [turn, setTurn] = useState(0);
  const refresh = useCallback(() => setTurn((n) => n + 1), []);
  // Again when your own scores arrive, so you see them right away.
  useEffect(() => {
    if (section === 'day' || section === 'week') return;
    let old = false;
    setLoading(true);
    void window.rlj.leaderboardBoard(section).then((b) => {
      if (old) return;
      setLoading(false);
      // Without a connection the last board stays.
      if ('error' in b) setError(b.error);
      else {
        setError('');
        setRows(b.rows);
      }
    });
    return () => {
      old = true;
      setLoading(false);
    };
  }, [section, turn, status.lastSent, status.name]);

  const pick = (s: Section) => {
    if (s === section) return;
    setRows(null);
    setError('');
    setSection(s);
    setSort(s === 'all' ? 'training' : 'trainingDay');
  };
  const open = (player: string) => navigate({ name: 'player', player });
  const sections: [Section, string][] = [
    ['season', now ? `Season ${now.number}` : 'This season'],
    ['day', 'Today'],
    ['week', 'This week'],
    ['all', 'All time'],
  ];
  const leave = async () => {
    const ok = await confirmDialog({
      title: 'Leave the leaderboard?',
      body: "Your name, scores, profile, connected accounts and sign-in are deleted from it. This can't be undone, but you can join again: your journal stays as it is.",
      confirmLabel: 'Leave and delete',
      danger: true,
    });
    if (ok) await window.rlj.leaderboardLeave();
  };

  return (
    <>
      {status.nameTaken && (
        <div className="card small lb-error" role="alert">
          Somebody on the leaderboard already has the name {status.nameTaken}, so you still show as {status.name}. Pick another name on your{' '}
          <button className="crumb-btn" onClick={() => navigate({ name: 'profile' })}>
            Profile page
          </button>
          .
        </div>
      )}
      {status.accountTaken && (
        <div className="card small lb-error" role="alert">
          One of your Rocket League accounts is already connected to another player, so it doesn't count as yours. If it isn't yours, remove it on the Accounts page.
        </div>
      )}
      {!status.share && (
        <div className="card small lb-share">
          <span>Other players can't open your full profile or add you as a friend. Show them your picture, title and most trained activities, and let connected players see your RL Journal name when one of your Rocket League accounts is in their game? Your games are then sent as scrambled codes too, to find the ones that are also in your friends' journals.</span>
          <button className="btn small" onClick={() => void window.rlj.leaderboardShare(true)}>
            <Eye size={13} /> Show my profile
          </button>
        </div>
      )}
      <div className="lb-bar">
        <div className="chips">
          {sections.map(([id, label]) => (
            <button key={id} className={`chip ${section === id ? 'on' : ''}`} aria-pressed={section === id} onClick={() => pick(id)}>
              {label}
            </button>
          ))}
        </div>
        {section !== 'day' && section !== 'week' && (
          <div className="chips lb-sorts">
            <span className="muted small">Sort by</span>
            {SORTS.map(([id, label]) => (
              <button key={id} className={`chip ${sort === id ? 'on' : ''}`} aria-pressed={sort === id} onClick={() => setSort(id)}>
                {label}
              </button>
            ))}
          </div>
        )}
        <button className="icon-btn" onClick={refresh} disabled={loading} title="Refresh" aria-label="Refresh">
          <RefreshCw size={15} />
        </button>
      </div>

      {section === 'day' ? (
        <DayBoard turn={turn} onOpen={open} />
      ) : section === 'week' ? (
        <WeekBoard turn={turn} onOpen={open} />
      ) : (
        <>
          {error && error !== status.error && <div className="card small lb-error">{error}</div>}
          {rows ? <LeaderboardTable rows={rows} sort={sort} scope={section} onOpen={open} /> : !error && <EmptyState icon={<Trophy size={26} />} title="Loading the leaderboard…" />}
          <div className="muted small lb-note">
            {section === 'all' && `All time counts everything since season 25 started (${formatLongDate(LB_FROM)}). `}
            Averages a day: over the last 7 days, and over all days of this season so far. Today counts too.
            {(sort === 'trainingDay' || sort === 'gamesDay') && ' Sorted by the last 7 days.'}
          </div>
        </>
      )}

      {status.share && <TitlePicker />}

      <div className="lb-foot">
        <span className="muted small">
          {status.waiting ? 'Your newest scores are waiting to be sent.' : status.lastSent ? `Your scores were sent ${relativeTime(status.lastSent)}.` : 'Your scores are on their way.'}
        </span>
        <span className="row" style={{ gap: 6 }}>
          {status.share && (
            <button className="btn small ghost" onClick={() => void window.rlj.leaderboardShare(false)} title="Others then only see what's on the leaderboard itself, not your picture, title and activities. They can't add you or recognize you in games either.">
              <EyeOff size={13} /> Hide my profile
            </button>
          )}
          <button className="btn small ghost" onClick={() => void window.rlj.leaderboardSignOut()} title="Stop sending from this PC. Your scores stay on the leaderboard.">
            <LogOut size={13} /> Sign out
          </button>
          <button className="btn small ghost" onClick={() => void leave()}>
            <Trash2 size={13} /> Leave and delete my scores
          </button>
        </span>
      </div>
    </>
  );
}

/** 1.60 (owner's wish): choose whether a title shows under your name here, and which. Off until you pick one; apart from the one on your Profile. */
export function TitlePicker() {
  const mutate = useStore((s) => s.mutate);
  const { titles, shown } = useMyTitles();
  if (!titles.length) return null;
  const pick = (id: string) =>
    mutate((d) => {
      if (id) d.settings.boardTitle = id;
      else delete d.settings.boardTitle;
    });
  return (
    <label className="lb-pick small">
      <Award size={14} /> Title on the leaderboard
      <select className="input small" value={shown?.id ?? ''} onChange={(e) => pick(e.target.value)}>
        <option value="">Don't show a title</option>
        {titles.map((t) => (
          <option key={t.id} value={t.id}>
            {t.text}
          </option>
        ))}
      </select>
    </label>
  );
}

type Column = [label: string, value: (r: LbRow) => string];
const WEEK: [string, Column[]] = ['Last 7 days avg', [['Training a day', (r) => fmtMinutes(r.weekMinutes)], ['Games a day', (r) => fmtNum(r.weekGames, 1)]]];
const AVERAGE: [string, Column[]] = ['Season avg', [['Training a day', (r) => fmtMinutes(r.seasonMinutes)], ['Games a day', (r) => fmtNum(r.seasonGames, 1)]]];
const total = (title: string): [string, Column[]] => [title, [['Training', (r) => `${fmtNum(r.hours)} h`], ['Ranked games', (r) => fmtNum(r.games)]]];
/** 1.50 (owner's wish): the season starts with the averages of the last 7 days, then the season's, then its total. */
const COLUMNS = { season: [WEEK, AVERAGE, total('Season total')], all: [total('All time total'), WEEK, AVERAGE] };

export function LeaderboardTable({ rows, sort, scope, onOpen }: { rows: LbRow[]; sort: LbSort; scope: 'season' | 'all'; onOpen: (name: string) => void }) {
  const list = sortBoard(rows, sort);
  const groups = COLUMNS[scope];
  return (
    <div className="card lb-card">
      <table className="lb-table lb-groups">
        <thead>
          <tr>
            <th rowSpan={2}>#</th>
            <th rowSpan={2}>Player</th>
            <th rowSpan={2}>Rank</th>
            {groups.map(([title]) => (
              <th key={title} colSpan={2} className="lb-group">
                {title}
              </th>
            ))}
          </tr>
          <tr className="lb-sub">
            {groups.map(([title, cols]) =>
              cols.map(([label]) => (
                <th key={title + label} className="num">
                  {label}
                </th>
              )),
            )}
          </tr>
        </thead>
        <tbody>
          {list.map((r, i) => (
            <tr key={r.name} className={r.me ? 'me' : ''}>
              <td className={`lb-place p${i + 1}`}>{i + 1}</td>
              <PlayerCell r={r} onOpen={onOpen} />
              <RankCell level={r.level} />
              {groups.map(([title, cols], g) =>
                cols.map(([label, value]) => (
                  <td key={title + label} className={`num ${g ? '' : 'lb-lead'}`}>
                    {value(r)}
                  </td>
                )),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

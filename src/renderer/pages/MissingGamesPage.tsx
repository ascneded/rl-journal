// 1.55: is every game in the journal? What Rocket League's own log says, games to add, and deleted games to bring back.
import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Plus, RefreshCw, RotateCcw, TriangleAlert, X } from 'lucide-react';
import { useStore } from '../store';
import { formatDate, relativeTime } from '../lib/dates';
import { activityById, setMatchResult } from '../lib/journal';
import { addMissing, askWhoWon, bringBack, type MissingGame } from '../lib/missing';
import { checkGames } from '../gamesRuntime';
import { WhoWon } from '../components/WhoWon';
import type { Account, MatchRecord } from '../../shared/model';

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const count = (n: number) => `${n} game${n === 1 ? '' : 's'}`;

function Result({ result, leftEarly, score }: { result: string; leftEarly?: boolean; score: string }) {
  return (
    <span className={`mg-result ${result === 'win' ? 'up' : result === 'loss' ? 'down' : 'muted'}`}>
      {result === 'win' ? 'Win' : result === 'loss' ? (leftEarly ? 'Forfeit' : 'Loss') : ''} {score}
    </span>
  );
}

function Row(p: { at: string; date: string; mode: string; account?: Account; children: React.ReactNode }) {
  return (
    <div className="mg-row">
      <span className="mg-when">
        {formatDate(p.date, { month: 'short', day: 'numeric' })} <span className="muted">{time(p.at)}</span>
      </span>
      <b className="mg-mode">{p.mode}</b>
      <span className="mg-account muted small">
        {p.account && <span className="acct-dot" style={{ ['--acct' as any]: p.account.color }} />} {p.account?.label}
      </span>
      {p.children}
    </div>
  );
}

const scoreOf = (m: MatchRecord) => (m.teamScore !== undefined ? `${m.teamScore}–${m.opponentScore ?? 0}` : '');

export function MissingGamesPage() {
  const data = useStore((s) => s.data);
  const report = useStore((s) => s.games);
  const mutate = useStore((s) => s.mutate);
  const navigate = useStore((s) => s.navigate);
  const toast = useStore((s) => s.toast);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Record<string, 'win' | 'loss'>>({});
  const [all, setAll] = useState(false);
  const account = (id?: string) => data.accounts.find((a) => a.id === id);
  const have = useMemo(() => new Set(data.matches.map((m) => m.guid?.toUpperCase())), [data.matches]);
  const left = data.gamesLeftOut ?? [];
  const missing = (report?.missing ?? []).filter((m) => !have.has(m.guid) && !left.includes(m.guid)).sort((a, b) => (a.at < b.at ? 1 : -1));
  const unknown = data.matches.filter((m) => askWhoWon(data, m)).reverse();
  const logged = report ? report.logged + report.missing.filter((m) => have.has(m.guid)).length : 0;
  const found = data.matches.filter((m) => m.fromLog && !askWhoWon(data, m)).reverse();
  const removed = data.removedGames ?? [];
  const known = (m: MissingGame): MissingGame => (m.result === 'unknown' && picked[m.guid] ? { ...m, result: picked[m.guid] } : m);

  useEffect(() => void checkGames(), []);
  const recheck = async () => {
    setBusy(true);
    await checkGames();
    setBusy(false);
  };
  const add = (list: MissingGame[]) => {
    let n = 0;
    mutate((d) => {
      for (const m of [...list].reverse()) if (addMissing(d, known(m))) n++;
    });
    toast({ kind: n ? 'success' : 'error', title: n ? `${count(n)} added` : 'Not added', body: n ? 'They’re on the days you played them.' : 'There’s no season for that day.' });
    void checkGames();
  };
  const leaveOut = (m: MissingGame) => mutate((d) => void (d.gamesLeftOut = [...(d.gamesLeftOut ?? []), m.guid].slice(-500)));
  const back = (list: MatchRecord[]) => {
    let n = 0;
    mutate((d) => {
      for (const m of list) if (bringBack(d, m)) n++;
    });
    toast({ kind: n ? 'success' : 'error', title: n ? `${count(n)} brought back` : 'Not brought back', body: n ? undefined : 'Its season is gone.' });
  };

  return (
    <div className="page missing-page">
      <div className="page-header">
        <div>
          <h1>Missing games</h1>
          <div className="subtitle">Your journal compared with Rocket League’s own log of the matches you played.</div>
        </div>
        <div className="actions">
          <button className="btn" onClick={recheck} disabled={busy}>
            <RefreshCw size={15} className={busy ? 'spin' : ''} /> Check now
          </button>
        </div>
      </div>

      {!data.settings.liveGameEnabled ? (
        <div className="callout warn">
          <TriangleAlert size={16} />
          <div>Auto-logging is off (Accounts & Sync), so games aren’t compared.</div>
        </div>
      ) : !report ? (
        <div className="muted small">Comparing…</div>
      ) : missing.length ? (
        <div className="callout warn">
          <TriangleAlert size={16} />
          <div>
            {count(missing.length)} you played {missing.length === 1 ? 'isn’t' : 'aren’t'} in your journal. The other {logged} since{' '}
            {report.from ? formatDate(report.from.slice(0, 10)) : 'the last check'} are.
          </div>
        </div>
      ) : (
        <div className={`callout ${report.found ? 'good' : 'warn'}`}>
          {report.found ? <CheckCircle2 size={16} /> : <TriangleAlert size={16} />}
          <div>
            {report.found
              ? `All ${logged} games since ${report.from ? formatDate(report.from.slice(0, 10)) : 'the last check'} are in your journal.`
              : 'Rocket League’s log wasn’t found on this PC, so only games the app saw itself are checked.'}{' '}
            <span className="muted">Checked {relativeTime(report.checkedAt)}.</span>
          </div>
        </div>
      )}

      {missing.length > 0 && (
        <section>
          <div className="section-title">
            <h2>Not in your journal</h2>
            <button className="btn primary small" onClick={() => add(missing)}>
              <Plus size={14} /> Add {missing.length === 1 ? 'it' : `all ${missing.length}`}
            </button>
          </div>
          <div className="card mg-card">
            {missing.map((m) => {
              const k = known(m);
              const s = m.mine !== undefined ? `${m.mine}–${m.theirs}` : m.score ? (k.result === 'loss' ? `${m.score[1]}–${m.score[0]}` : `${m.score[0]}–${m.score[1]}`) : '';
              return (
                <Row key={m.guid} at={m.at} date={m.date} mode={m.mode} account={account(m.accountId)}>
                  {m.result === 'unknown' ? (
                    <>
                      <span className="mg-result muted">{s}</span>
                      <WhoWon value={picked[m.guid]} onPick={(r) => setPicked((p) => ({ ...p, [m.guid]: r }))} />
                    </>
                  ) : (
                    <Result result={k.result} leftEarly={m.leftEarly} score={s} />
                  )}
                  <span className="mg-actions">
                    {m.doubt === 'hand' && (
                      <span className="muted tiny">
                        You added {count(m.hand ?? 1)} by hand that day. Is this {m.hand === 1 ? 'it' : 'one of them'}?
                      </span>
                    )}
                    {m.doubt === 'account' && <span className="muted tiny">Played on an account that isn’t in your journal.</span>}
                    <button className="btn small" onClick={() => add([m])}>
                      <Plus size={13} /> Add
                    </button>
                    {m.doubt === 'hand' ? (
                      <button className="btn small" title="It’s one of the games you added by hand" onClick={() => leaveOut(m)}>
                        Already there
                      </button>
                    ) : (
                      <button className="icon-btn" title="Leave this game out (don’t ask again)" aria-label="Leave this game out" onClick={() => leaveOut(m)}>
                        <X size={14} />
                      </button>
                    )}
                  </span>
                </Row>
              );
            })}
          </div>
          <p className="muted small">
            Other games the app missed are added by themselves. These are only added if you say so, so that nothing counts twice.
          </p>
        </section>
      )}

      {unknown.length > 0 && (
        <section>
          <div className="section-title">
            <h2>Who won?</h2>
          </div>
          <div className="card mg-card">
            {unknown.slice(0, 30).map((m) => (
              <Row key={m.id} at={m.at} date={m.date} mode={activityById(data, m.activityId)?.name ?? m.mode} account={account(m.accountId)}>
                {m.finalScore && <span className="mg-result muted">{`${m.finalScore[0]}–${m.finalScore[1]}`}</span>}
                <WhoWon onPick={(r) => mutate((d) => void setMatchResult(d, m.id, r))} />
              </Row>
            ))}
          </div>
          <p className="muted small">These are in your journal without a win or a loss: Rocket League’s log doesn’t say who won.</p>
        </section>
      )}

      {found.length > 0 && (
        <section>
          <div className="section-title">
            <h2>Added from Rocket League’s log</h2>
          </div>
          <div className="card mg-card">
            {found.slice(0, 40).map((m) => (
              <Row key={m.id} at={m.at} date={m.date} mode={activityById(data, m.activityId)?.name ?? m.mode} account={account(m.accountId)}>
                <Result result={m.result} leftEarly={m.leftEarly} score={scoreOf(m)} />
                <span className="mg-actions">
                  <button className="btn small" onClick={() => navigate({ name: 'day', seasonId: m.seasonId, dayId: m.dayId })}>
                    Open the day
                  </button>
                </span>
              </Row>
            ))}
          </div>
          <p className="muted small">Games the app had missed. If one shouldn’t be there, delete it on its day: it won’t come back.</p>
        </section>
      )}

      <section>
        <div className="section-title">
          <h2>Deleted games</h2>
          {removed.length > 1 && (
            <button className="btn small" onClick={() => back(removed.map((r) => r.match))}>
              <RotateCcw size={14} /> Bring back all {removed.length}
            </button>
          )}
        </div>
        {removed.length === 0 ? (
          <p className="muted small">Games you delete are kept here for 90 days, so you can bring them back.</p>
        ) : (
          <div className="card mg-card">
            {(all ? removed : removed.slice(0, 20)).map((r) => (
              <Row key={r.match.id} at={r.match.at} date={r.match.date} mode={r.match.mode} account={account(r.match.accountId)}>
                <Result result={r.match.result} leftEarly={r.match.leftEarly} score={scoreOf(r.match)} />
                <span className="mg-actions">
                  <span className="muted tiny">Deleted {relativeTime(r.at)}</span>
                  <button className="btn small" onClick={() => back([r.match])}>
                    <RotateCcw size={13} /> Bring back
                  </button>
                </span>
              </Row>
            ))}
            {!all && removed.length > 20 && (
              <button className="btn ghost small" onClick={() => setAll(true)}>
                Show all {removed.length}
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

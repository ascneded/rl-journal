// Routines started on a day: tick items off, run their timers one after another.
import { useState } from 'react';
import { Check, ChevronDown, ListChecks, MonitorUp, Pause, PenLine, Play, Plus, Repeat, RotateCcw, SkipForward, Timer, Trash2, Watch } from 'lucide-react';
import { useStore } from '../store';
import {
  activityById,
  canBeAmount,
  canSkipRoutineItem,
  completeRoutineItem,
  findDayRoutine,
  findSeason,
  fmtItemPlan,
  fmtItemValue,
  itemKind,
  itemTarget,
  nextRoutineItem,
  removeDayRoutine,
  routineLengthLabel,
  routineItemStates,
  routineProgress,
  sectionById,
  sectionLabel,
  startRoutineOnDay,
  undoRoutineItem,
} from '../lib/journal';
import { fmtMinutes } from '../lib/format';
import { resumeLabel, resumeRoutine, unfinishedRoutine } from '../lib/routineGo';
import { afterRoutineAdded, changeRoutineItemNow, clockLabel, skipRoutineItemNow, startRoutineItemTimer } from '../lib/routineTimer';
import { confirmDialog, Modal, NumberInput, Segmented } from './ui';
import { displayMs, fmtClock, isCount, isEnded, isReady, isRunning } from '../../shared/timer';
import { AddTimeButtons, useTick, RESTART_TITLE, timerActions, useRestartable } from './TimerPill';
import { PlaceChip } from './TrainingPlace';
import { itemPlace } from '../lib/maps';
import { prepareTraining } from '../mapsRuntime';
import type { Day, DayRoutine, DayRoutineItem, RoutineItemKind, Season } from '../../shared/model';
import type { RoutineItemState } from '../lib/journal';

function useDayMutate(seasonId: string, dayId: string) {
  const mutate = useStore((s) => s.mutate);
  return (fn: (day: Day) => void) =>
    mutate((d) => {
      const day = findSeason(d, seasonId)?.days.find((x) => x.id === dayId);
      if (day) fn(day);
    });
}

export function DayRoutines({ season, day }: { season: Season; day: Day }) {
  if (!day.routines?.length) return null;
  return (
    <>
      {day.routines.map((dr) => (
        <DayRoutineCard key={dr.id} season={season} day={day} dr={dr} />
      ))}
    </>
  );
}

/** "10m", "12m / 10m" (did more, or partly done), "50×", "Stopwatch". */
function ItemValue({ item, st }: { item: DayRoutineItem; st: RoutineItemState }) {
  const target = itemTarget(item);
  const progress = st.progress;
  if (target === undefined) {
    if (progress > 0) return <>{fmtMinutes(progress)}</>;
    return <span className="muted">{st.done ? '—' : 'Stopwatch'}</span>;
  }
  if (progress > 0 && progress !== target) {
    return (
      <>
        {fmtItemValue(item, progress)} <span className="muted tiny">/ {fmtItemValue(item, target)}</span>
      </>
    );
  }
  return <>{fmtItemValue(item, target)}</>;
}

function tickTitle(item: DayRoutineItem, st: RoutineItemState) {
  if (st.done) return st.outside ? 'Untick (what you logged outside the routine stays on the day)' : 'Untick (takes what it added off the day again)';
  const kind = itemKind(item);
  if (kind === 'stopwatch') return 'Tick off without adding time (use the stopwatch to time it)';
  return `Tick off: adds the ${fmtItemValue(item, st.remaining)} still missing to the day`;
}

function DayRoutineCard({ season, day, dr }: { season: Season; day: Day; dr: DayRoutine }) {
  const data = useStore((s) => s.data);
  const timer = useStore((s) => s.timer);
  const toast = useStore((s) => s.toast);
  const mutateDay = useDayMutate(season.id, day.id);
  const [logging, setLogging] = useState<{ itemId: string; value: string } | null>(null);
  // 1.65 (owner's wish): another kind of timer or another time for one training, only on this day.
  const [editing, setEditing] = useState<{ itemId: string; kind: RoutineItemKind; value: string } | null>(null);
  const states = routineItemStates(day);
  const stateOf = (id: string): RoutineItemState => states.get(id) ?? { progress: 0, done: false, remaining: 0, outside: 0 };
  const p = routineProgress(day, dr);
  const next = nextRoutineItem(day, dr);
  const runningHere = timer?.routine?.dayRoutineId === dr.id ? timer : null;
  useTick(!!runningHere);
  const restartable = useRestartable();
  const ref = (itemId: string) => ({ seasonId: season.id, dayId: day.id, dayRoutineId: dr.id, itemId });

  const toggleItem = (itemId: string, done: boolean | undefined) => {
    // An amount on the overlay or a finished timer: ticking it is the same as pressing done (auto-next goes on from it).
    if (runningHere?.routine?.itemId === itemId && (isCount(runningHere) || isEnded(runningHere)) && !done) {
      void window.rlj.timerControl('finish');
      return;
    }
    if (runningHere?.routine?.itemId === itemId) {
      toast({ kind: 'info', title: 'Its timer is running', body: 'Finish it from the timer, or cancel the timer first.' });
      return;
    }
    if (logging?.itemId === itemId) setLogging(null);
    mutateDay((d) => {
      if (done) undoRoutineItem(d, dr.id, itemId);
      else completeRoutineItem(d, dr.id, itemId);
    });
    if (!done) prepareNext();
  };

  /** Ticked off by hand with auto-next on: get the next training's map ready (its timer waits for you). */
  const prepareNext = () => {
    const s = useStore.getState();
    if (!dr.autoNext || s.timer) return;
    const d = findSeason(s.data, season.id)?.days.find((x) => x.id === day.id);
    const list = d ? findDayRoutine(d, dr.id) : undefined;
    const n = d && list ? nextRoutineItem(d, list) : undefined;
    if (n) prepareTraining(n.activityId, false, n);
  };

  const saveEdit = async () => {
    if (!editing) return;
    const value = Number(editing.value);
    if (editing.kind !== 'stopwatch' && !(value > 0)) return;
    const { itemId, kind } = editing;
    if (await changeRoutineItemNow(ref(itemId), { kind, value: kind === 'stopwatch' ? undefined : value })) setEditing(null);
    else toast({ kind: 'info', title: 'Nothing changed', body: kind === 'time' ? 'You already have that much time on this training. Pick more minutes, or do the full time anyway.' : 'This training already has time on it.' });
  };

  const logAmount = () => {
    if (!logging) return;
    const v = Number(logging.value);
    if (!(v > 0)) return;
    mutateDay((d) => completeRoutineItem(d, dr.id, logging.itemId, v));
    setLogging(null);
    prepareNext();
  };

  const remove = async () => {
    const ok = await confirmDialog({
      title: `Remove “${dr.name}” from this day?`,
      body: p.done ? 'What it already added to the day stays.' : undefined,
      confirmLabel: 'Remove',
      danger: true,
    });
    if (!ok) return;
    if (runningHere) await window.rlj.timerControl('cancel');
    mutateDay((d) => removeDayRoutine(d, dr.id));
  };

  const nextAct = next ? activityById(data, next.activityId) : undefined;
  // The item the routine is on: the one with a timer, else the next one. It can be skipped while something else is still to do.
  const onItem = runningHere?.routine && !isEnded(runningHere) ? runningHere.routine.itemId : next?.id;
  const skippable = onItem && canSkipRoutineItem(day, dr, onItem) ? onItem : null;
  const skipName = skippable ? activityById(data, dr.items.find((i) => i.id === skippable)?.activityId ?? '')?.name : undefined;
  const skip = () => skippable && void skipRoutineItemNow(ref(skippable));
  const nextKind = next ? itemKind(next) : 'time';
  const nextClock = next ? clockLabel(day, next) : '';
  const pct = p.total ? (p.done / p.total) * 100 : 0;
  // Finished: only its top line is left; a click shows the list again. Going on with it and finishing again folds it again.
  const [opened, setOpened] = useState(false);
  if (opened && !p.complete) setOpened(false);
  const canFold = p.complete && !runningHere;
  const folded = canFold && !opened;
  const head = (
    <>
      <ListChecks size={16} color="var(--series-2, var(--orange))" />
      <b className="ellipsis">{dr.name}</b>
      <span className="muted small">
        {p.done}/{p.total}
        {p.minutesTotal > 0 && ` · ${fmtMinutes(p.minutesDone)} of ${fmtMinutes(p.minutesTotal)}`}
        {p.stopwatchMinutes > 0 && ` · ${fmtMinutes(p.stopwatchMinutes)} stopwatch`}
      </span>
      {p.complete && (
        <span className="badge green">
          <Check size={12} /> Done
        </span>
      )}
    </>
  );
  return (
    <div className={`card routine-card ${p.complete ? 'complete' : ''} ${folded ? 'folded' : ''}`}>
      <div className="row between" style={{ gap: 10, marginBottom: folded ? 0 : 10 }}>
        {canFold ? (
          <button className="routine-toggle" aria-expanded={!folded} title={folded ? 'Show the trainings' : 'Hide the trainings'} onClick={() => setOpened(folded)}>
            {head}
            <ChevronDown size={16} className="chev" />
          </button>
        ) : (
          <div className="row" style={{ gap: 8, minWidth: 0 }}>
            {head}
          </div>
        )}
        <div className="row" style={{ gap: 4 }}>
          {!folded && (
            <button
              className={`btn small ghost ${dr.autoNext ? 'on-toggle' : ''}`}
              title="When an item's timer ends, start the next item's timer by itself"
              aria-pressed={!!dr.autoNext}
              onClick={() =>
                mutateDay((d) => {
                  const x = findDayRoutine(d, dr.id);
                  if (x) x.autoNext = !x.autoNext;
                })
              }
            >
              <Repeat size={13} /> Auto-next {dr.autoNext ? 'on' : 'off'}
            </button>
          )}
          <button className="icon-btn" title="Remove this routine from the day" aria-label="Remove routine" onClick={remove}>
            <Trash2 size={15} />
          </button>
        </div>
      </div>
      {!folded && (
        <div className="progress" style={{ marginBottom: 10 }}>
          <div style={{ width: `${pct}%` }} />
        </div>
      )}
      <div className="routine-items" hidden={folded}>
        {(folded ? [] : dr.items).map((item, i) => {
          const act = activityById(data, item.activityId);
          const sec = act ? sectionById(data, act.sectionId) : undefined;
          const live = runningHere?.routine?.itemId === item.id ? runningHere : null;
          const kind = itemKind(item);
          const st = stateOf(item.id);
          const isLogging = logging?.itemId === item.id && !st.done;
          // Its timer was left halfway: it goes on from there.
          const clock = live ? '' : clockLabel(day, item);
          const edit = editing?.itemId === item.id && !st.done && !(live && isEnded(live)) ? editing : null;
          const canEdit = !!act && !st.done && !(live && (isEnded(live) || live.extra));
          // 1.65 (owner's wish): trained outside the routine, but you can still do the full time.
          const canFull = !!act && st.outside > 0 && !item.done && !(live && (isEnded(live) || live.extra));
          const plan = itemTarget(item);
          const value =
            live && !isCount(live) ? (
              <span className="live-clock">
                {isReady(live) && <span className="ri-ready">Ready · </span>}
                {isEnded(live) ? '0:00' : fmtClock(displayMs(live))}
              </span>
            ) : (
              <ItemValue item={item} st={st} />
            );
          return (
            <div
              key={item.id}
              className={`routine-item ${st.done ? 'done' : ''} ${live ? 'live' : ''} ${live && isReady(live) ? 'ready' : ''} ${live && isEnded(live) ? 'ended' : ''}`}
              style={{ ['--e-color' as any]: sec?.color }}
            >
              <button className={`check ${st.done ? 'on' : ''}`} onClick={() => toggleItem(item.id, st.done)} title={tickTitle(item, st)} aria-label={st.done ? 'Untick' : 'Tick off'}>
                {st.done && <Check size={13} />}
              </button>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="ri-name">
                  <span className="muted">{i + 1}.</span> {act?.name ?? 'Deleted activity'}
                </div>
                <div className="tiny muted ellipsis">
                  {act ? sectionLabel(data, act.sectionId) : ''}
                  {item.note ? ` · ${item.note}` : ''}
                  {item.skips && !st.done && !live ? (
                    <span className="ri-skipped"> · {clock || (st.progress && st.remaining ? `${fmtItemValue(item, st.remaining)} to go` : 'skipped')}, comes back at the end</span>
                  ) : clock ? (
                    <span className="ri-skipped"> · {clock}</span>
                  ) : null}
                </div>
                {st.outside ? (
                  <div className="tiny ri-full">
                    <span className="ri-prior">{fmtItemValue(item, st.outside)} logged outside the routine</span>
                    {canFull && (
                      <button className="ri-link" title="Don't count it here: do this training in full. What you logged stays on the day." onClick={() => void changeRoutineItemNow(ref(item.id), { full: true })}>
                        {plan === undefined ? 'Do it anyway' : `Do the full ${fmtItemValue(item, plan)}`}
                      </button>
                    )}
                  </div>
                ) : item.setAside && !st.done && plan !== undefined ? (
                  <div className="tiny ri-full">
                    <span className="muted">Doing the full {fmtItemValue(item, plan)}</span>
                    {!live && (
                      <button className="ri-link" title="Count what you logged outside the routine again" onClick={() => void changeRoutineItemNow(ref(item.id), { full: false })}>
                        Count the {fmtItemValue(item, item.setAside)} again
                      </button>
                    )}
                  </div>
                ) : null}
              </div>
              {act && !st.done && !isLogging && !edit && <PlaceChip place={itemPlace(item, act)} onLoad={() => prepareTraining(act.id, true, item)} />}
              {isLogging ? (
                <div className="row" style={{ gap: 4 }}>
                  <div className="input-suffix small-suffix" style={{ width: 92 }}>
                    <NumberInput value={logging.value} onChange={(v) => setLogging({ itemId: item.id, value: v })} placeholder="0" onEnter={logAmount} autoFocus />
                    <span className="suffix">×</span>
                  </div>
                  <button className="btn small primary" disabled={!(Number(logging.value) > 0)} onClick={logAmount}>
                    Log
                  </button>
                </div>
              ) : (
                <div className="ri-time">
                  {canEdit ? (
                    <button
                      className="ri-change"
                      aria-expanded={!!edit}
                      title="Change the time, or switch between timer and stopwatch (only for this day)"
                      onClick={() => setEditing(edit ? null : { itemId: item.id, kind, value: plan ? String(plan) : '' })}
                    >
                      {value}
                      <ChevronDown size={13} className="chev" />
                    </button>
                  ) : (
                    value
                  )}
                </div>
              )}
              {!st.done && kind === 'amount' && !live && !isLogging && (
                <button
                  className="icon-btn"
                  title="Show it on the in-game overlay with a done button (press ✓ there or the done shortcut)"
                  aria-label="Show on the overlay"
                  onClick={() => startRoutineItemTimer(ref(item.id))}
                >
                  <MonitorUp size={15} />
                </button>
              )}
              {(!st.done || live) &&
                (live && isEnded(live) ? (
                  <>
                    <AddTimeButtons compact />
                    <button className="icon-btn on-toggle" title="Done: log it" aria-label="Log the finished timer" onClick={() => window.rlj.timerControl('finish')}>
                      <Check size={15} />
                    </button>
                  </>
                ) : live && !isCount(live) ? (
                  <>
                    {restartable(live) && (
                      <button className="icon-btn" title={RESTART_TITLE} aria-label="Restart the timer" onClick={() => void timerActions(live).restart()}>
                        <RotateCcw size={15} />
                      </button>
                    )}
                    <button
                      className={`icon-btn ${isReady(live) ? 'on-toggle' : ''}`}
                      title={isReady(live) ? 'Start' : isRunning(live) ? 'Pause' : 'Resume'}
                      onClick={() => window.rlj.timerControl('toggle')}
                    >
                      {isRunning(live) ? <Pause size={15} /> : <Play size={15} />}
                    </button>
                  </>
                ) : kind === 'amount' ? (
                  <button
                    className={`icon-btn ${isLogging ? 'on-toggle' : ''}`}
                    title="Log how many you actually did"
                    aria-label="Log a different amount"
                    onClick={() => setLogging(isLogging ? null : { itemId: item.id, value: String(st.remaining || '') })}
                  >
                    <PenLine size={15} />
                  </button>
                ) : kind === 'stopwatch' ? (
                  <button className="icon-btn" title={clock ? `Go on with its stopwatch (${clock})` : 'Start a stopwatch for this'} aria-label="Start stopwatch" onClick={() => startRoutineItemTimer(ref(item.id))}>
                    <Watch size={15} />
                  </button>
                ) : (
                  <button className="icon-btn" title={clock ? `Go on with its timer (${clock})` : `Start a ${fmtMinutes(st.remaining)} timer for this`} aria-label="Start timer" onClick={() => startRoutineItemTimer(ref(item.id))}>
                    <Timer size={15} />
                  </button>
                ))}
              {edit && (
                <div className="ri-edit">
                  <Segmented
                    value={edit.kind}
                    options={[
                      { value: 'time' as RoutineItemKind, label: 'Timer' },
                      { value: 'stopwatch' as RoutineItemKind, label: 'Stopwatch' },
                      ...(canBeAmount(item) && !(live && !isCount(live) && !isReady(live)) ? [{ value: 'amount' as RoutineItemKind, label: 'Amount' }] : []),
                    ]}
                    onChange={(k) => setEditing({ ...edit, kind: k, value: k === kind && plan ? String(plan) : k === 'stopwatch' || edit.kind === 'stopwatch' ? edit.value : '' })}
                  />
                  {edit.kind !== 'stopwatch' && (
                    <div className="input-suffix small-suffix" style={{ width: 92 }}>
                      <NumberInput value={edit.value} onChange={(v) => setEditing({ ...edit, value: v })} placeholder="0" onEnter={() => void saveEdit()} />
                      <span className="suffix">{edit.kind === 'time' ? 'min' : '×'}</span>
                    </div>
                  )}
                  <button className="btn small primary" disabled={edit.kind !== 'stopwatch' && !(Number(edit.value) > 0)} onClick={() => void saveEdit()}>
                    Save
                  </button>
                  <span className="muted tiny">Only for this day</span>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {(next && !runningHere) || skippable ? (
        <div className="routine-go">
          {next && !runningHere && (
        <button
          className="btn primary"
          style={{ flex: 1 }}
          onClick={() => (nextKind === 'amount' ? toggleItem(next.id, false) : startRoutineItemTimer(ref(next.id)))}
        >
          {nextKind === 'amount' ? (
            <>
              <Check size={15} /> Done: {fmtItemValue(next, stateOf(next.id).remaining)} {nextAct?.name ?? 'next item'}
            </>
          ) : nextKind === 'stopwatch' ? (
            <>
              <Watch size={15} /> {p.done || stateOf(next.id).progress ? 'Continue' : 'Start'}: {nextAct?.name ?? 'next item'} · stopwatch{nextClock ? ` ${nextClock}` : ''}
            </>
          ) : (
            <>
              <Play size={15} /> {p.done || stateOf(next.id).progress ? 'Continue' : 'Start'}: {nextAct?.name ?? 'next item'} · {nextClock || fmtMinutes(stateOf(next.id).remaining)}
            </>
          )}
        </button>
          )}
          {skippable && (
            <button className="btn" onClick={skip} title={`Skip ${skipName ?? 'this'} for now: the routine goes on, and comes back to it at the end`}>
              <SkipForward size={15} /> Skip{runningHere ? ` ${skipName ?? ''}` : ''}
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** Pick a saved routine to start on a day. */
export function StartRoutineModal({ season, day, onClose }: { season: Season; day: Day; onClose: () => void }) {
  const data = useStore((s) => s.data);
  const timer = useStore((s) => s.timer);
  const mutate = useStore((s) => s.mutate);
  const navigate = useStore((s) => s.navigate);
  const start = (routineId: string, runNow: boolean) => {
    const routine = data.routines.find((r) => r.id === routineId);
    if (!routine) return;
    let dayRoutineId = '';
    mutate((d) => {
      const target = findSeason(d, season.id)?.days.find((x) => x.id === day.id);
      if (!target) return;
      dayRoutineId = startRoutineOnDay(target, routine).id;
    });
    onClose();
    if (dayRoutineId) void afterRoutineAdded({ seasonId: season.id, dayId: day.id, dayRoutineId }, runNow);
  };
  return (
    <Modal title="Start a routine" subtitle="Its items are added to this day as a checklist. Anything you already logged today counts towards it." onClose={onClose}>
      {data.routines.length === 0 ? (
        <div className="stack" style={{ gap: 12 }}>
          <div className="muted small">You don't have any routines yet. A routine is a list of trainings with a time or an amount each, e.g. Freeplay 10 min, 50 shots in a training pack.</div>
          <button
            className="btn primary"
            onClick={() => {
              onClose();
              navigate({ name: 'routines' });
            }}
          >
            <Plus size={15} /> Create a routine
          </button>
        </div>
      ) : (
        <div className="stack" style={{ gap: 8 }}>
          {data.routines.map((r) => {
            const halfway = unfinishedRoutine(day, r.id);
            const already = day.routines?.some((x) => x.routineId === r.id);
            const length = routineLengthLabel(r.items);
            return (
              <div key={r.id} className="routine-pick">
                <div style={{ minWidth: 0, flex: 1 }}>
                  <b>{r.name}</b>
                  {already && <span className="badge blue" style={{ marginLeft: 8 }}>On this day</span>}
                  <div className="tiny muted ellipsis">
                    {r.items.length} item{r.items.length === 1 ? '' : 's'}
                    {length ? ` · ${length}` : ''} ·{' '}
                    {r.items.map((i) => `${activityById(data, i.activityId)?.name ?? '?'} ${fmtItemPlan(i).toLowerCase()}`).join(', ')}
                  </div>
                </div>
                {halfway ? (
                  <button
                    className="btn small primary"
                    title={`Go on with it: ${resumeLabel(data, day, halfway, timer)}`}
                    onClick={() => {
                      onClose();
                      void resumeRoutine({ seasonId: season.id, dayId: day.id, dayRoutineId: halfway.id });
                    }}
                  >
                    <Play size={13} /> Resume
                  </button>
                ) : (
                  <>
                    <button className="btn small" disabled={!r.items.length} onClick={() => start(r.id, false)}>
                      Add to day
                    </button>
                    <button className="btn small primary" disabled={!r.items.length} onClick={() => start(r.id, true)} title="Add it and start the first item's timer">
                      <Play size={13} /> Start now
                    </button>
                  </>
                )}
              </div>
            );
          })}
          <button
            className="btn ghost small"
            style={{ alignSelf: 'flex-start' }}
            onClick={() => {
              onClose();
              navigate({ name: 'routines' });
            }}
          >
            Manage routines
          </button>
        </div>
      )}
    </Modal>
  );
}

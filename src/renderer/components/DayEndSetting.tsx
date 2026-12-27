// 1.51: when a day ends: at a press of "End day", by itself at a time you choose, or at midnight.
import { useState } from 'react';
import { useStore } from '../store';
import { currentDate, dayEndMode, dayEndsAt, DEFAULT_DAY_END_TIME, setDayEnd, validDayEndTime } from '../lib/journal';
import { formatDate, toISO } from '../lib/dates';
import { dayEndTimeLabel } from './DayTools';
import { Segmented } from './ui';

export function DayEndSetting() {
  const settings = useStore((s) => s.data.settings);
  const mutate = useStore((s) => s.mutate);
  const mode = dayEndMode(settings);
  // The time stays in the box while another choice is on.
  const [time, setTime] = useState(settings.dayEndTime ?? DEFAULT_DAY_END_TIME);
  const cur = currentDate(settings);
  const ends = mode === 'time' ? dayEndsAt(cur, settings.dayEndTime!) : null;
  const desc =
    mode === 'button'
      ? 'Games are logged to the current day until you press End day (in the sidebar or on the day), so a session that goes past midnight stays on the day it started. A day left open for a whole extra day ends by itself.'
      : mode === 'midnight'
        ? 'A new day starts at midnight.'
        : ends!.getHours() < 12
          ? `Pick a time you’re never playing at. What you do in the night before ${dayEndTimeLabel(settings.dayEndTime!)} still counts for the day before. You can still press End day to end one earlier.`
          : `From ${dayEndTimeLabel(settings.dayEndTime!)} on, what you do counts for the next day. You can still press End day to end one earlier.`;
  return (
    <div className="row between" style={{ padding: '10px 0', alignItems: 'flex-start', gap: 16 }}>
      <div>
        <div style={{ fontWeight: 500 }}>When a day ends</div>
        <div className="muted small">{desc}</div>
        {ends && (
          <div className="small" style={{ marginTop: 4 }}>
            The current day ({formatDate(cur, { weekday: 'short', month: 'short', day: 'numeric' })}) ends {formatDate(toISO(ends), { weekday: 'long' })} at {dayEndTimeLabel(settings.dayEndTime!)}.
          </div>
        )}
      </div>
      <div className="row" style={{ flexShrink: 0, gap: 8, whiteSpace: 'nowrap' }}>
        {mode === 'time' && (
          <input
            type="time"
            className="input"
            style={{ width: 118 }}
            aria-label="Time a day ends"
            value={time}
            onChange={(e) => {
              const v = e.target.value;
              setTime(v);
              if (validDayEndTime(v)) mutate((d) => setDayEnd(d, 'time', v));
            }}
            onBlur={() => setTime(useStore.getState().data.settings.dayEndTime ?? DEFAULT_DAY_END_TIME)}
          />
        )}
        <Segmented
          value={mode}
          onChange={(v) => mutate((d) => setDayEnd(d, v, validDayEndTime(time) ? time : DEFAULT_DAY_END_TIME))}
          options={[
            { value: 'button', label: 'When I press End day' },
            { value: 'time', label: 'At a set time' },
            { value: 'midnight', label: 'At midnight' },
          ]}
        />
      </div>
    </div>
  );
}

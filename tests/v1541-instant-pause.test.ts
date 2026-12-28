// 1.54.1: on Windows the timer pauses the moment you leave Rocket League; Linux keeps its 1.5 s.
import { describe, expect, it } from 'vitest';
import { AwayPauser, awayTiming, type AwayTimer } from '../src/shared/awayPause';

const running: AwayTimer = { running: true, pausable: true, pausedByAway: false, startedAt: 0 };
const paused: AwayTimer = { running: false, pausable: true, pausedByAway: true, startedAt: null };

describe('pausing when you tab out', () => {
  it('Windows: at once, and on again at once', () => {
    const { graceMs, pollMs } = awayTiming(true);
    expect(pollMs).toBeLessThanOrEqual(100);
    const p = new AwayPauser(graceMs);
    p.tick('game', running, 1000);
    expect(p.tick(null, running, 1050)).toBeNull(); // between two windows
    expect(p.tick('away', running, 1100)).toEqual({ do: 'pause', at: 1100 });
    expect(p.tick('game', paused, 1200)).toEqual({ do: 'resume' });
    expect(p.tick('away', running, 1300)).toEqual({ do: 'pause', at: 1300 });
  });

  it('Linux: unchanged', () => {
    expect(awayTiming(false)).toEqual({ graceMs: 1500, pollMs: 500 });
    const p = new AwayPauser(awayTiming(false).graceMs);
    p.tick('game', running, 0);
    expect(p.tick('away', running, 500)).toBeNull();
    expect(p.tick('away', running, 1999)).toBeNull();
    expect(p.tick('away', running, 2000)).toEqual({ do: 'pause', at: 500 });
  });
});

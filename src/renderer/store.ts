import { create } from 'zustand';
import type { AppData, LiveStatus, LocalPlayer, UpdateStatus } from '../shared/model';
import { EMPTY_MAPS, type MapsState } from '../shared/maps';
import type { OverlayPrompt } from '../shared/prompt';
import type { LbMvpWin, LbStatus, LbWeekWin } from '../shared/leaderboard';
import type { TimerState } from '../shared/timer';
import { DEFAULT_ICON, type AppIconState } from '../shared/icons';
import { createDefaultData, normalizeData } from './lib/journal';
import { setTimeFormat, uid } from './lib/format';
import { keepRemovedGames, type MissingGame } from './lib/missing';
import { setRankStyle, wantedRankStyle } from './lib/rankStyle';
import type { PlayerTitle } from './lib/titles';

/** Tabs of the Settings page. */
export type SettingsTab = 'appearance' | 'sections' | 'games' | 'timer' | 'app' | 'data';

export type View =
  | { name: 'home' }
  | { name: 'season'; seasonId: string }
  | { name: 'day'; seasonId: string; dayId: string }
  | { name: 'stats'; seasonId?: string }
  | { name: 'routines' }
  | { name: 'maps' }
  | { name: 'profile' }
  | { name: 'ranks' }
  | { name: 'friends' }
  | { name: 'leaderboard' }
  | { name: 'player'; player: string }
  | { name: 'accounts' }
  | { name: 'games' }
  | { name: 'settings'; tab?: SettingsTab }
  | { name: 'updates' }
  | { name: 'about' };

export interface Toast {
  id: string;
  title: string;
  body?: string;
  kind: 'success' | 'info' | 'error';
  view?: View;
}

export interface GamesReport {
  /** Rocket League's log folder was found. */
  found: boolean;
  from?: string;
  total: number;
  logged: number;
  missing: MissingGame[];
  checkedAt: string;
}

interface State {
  loaded: boolean;
  data: AppData;
  view: View;
  history: View[];
  liveStatus: LiveStatus;
  livePlayers: LocalPlayer[];
  update: UpdateStatus;
  timer: TimerState | null;
  /** 1.48: the user closed the in-game overlay for now. */
  overlayClosed: boolean;
  /** The map loader (kept by the main process). */
  maps: MapsState;
  /** What the overlay (and the top bar) shows below the timer: a question, or a map being loaded. */
  prompt: OverlayPrompt | null;
  /** 1.43: the shared leaderboard's sign-in and sending. */
  leaderboard: LbStatus;
  /** 1.55: how the journal compares with Rocket League's own log (null: not checked yet). */
  games: GamesReport | null;
  toasts: Toast[];
  /** 1.19: the rank the "Congratulations!" screen shows, or null when it's closed. */
  rankUp: number | null;
  /** 1.23.1: that rank was won with one big day (the screen starts with "Hard work pays off!"). */
  rankUpBigDay: boolean;
  /** 1.27: new ranked reward titles waiting for their "New item" screen, first one showing. */
  titleQueue: PlayerTitle[];
  /** 1.56: the days you were the MVP, as the leaderboard last said (null: not asked yet). */
  mvpWins: { won: LbMvpWin[]; total: number } | null;
  /** 1.57: the same for the MVP of the week. */
  weekWins: { won: LbWeekWin[]; total: number } | null;
  /** The app icon in use (Settings → Appearance). */
  appIcon: AppIconState;
  navigate: (v: View, opts?: { replace?: boolean }) => void;
  back: () => void;
  mutate: (fn: (draft: AppData) => void) => void;
  replaceData: (data: AppData) => void;
  toast: (t: Omit<Toast, 'id'>) => void;
  dismissToast: (id: string) => void;
  showRankUp: (level: number, bigDay?: boolean) => void;
  closeRankUp: () => void;
  /** 1.27: show the "New item" screen for these titles (after any already waiting). */
  showTitles: (titles: PlayerTitle[]) => void;
  /** Close the screen for the title showing (`all`: for every title waiting). */
  closeTitle: (all?: boolean) => void;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  // What's saved is the journal at that moment (a change can lead to another one before it's saved).
  saveTimer = setTimeout(() => {
    saveTimer = null;
    window.rlj?.saveData(useStore.getState().data);
  }, 250);
}

/** Saves now; true once it's on disk. */
export async function saveNow(): Promise<boolean> {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  return (await window.rlj.saveData(useStore.getState().data)) !== false;
}

export function flushSave() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
    window.rlj?.saveData(useStore.getState().data);
  }
}

export const useStore = create<State>((set, get) => ({
  loaded: false,
  data: createDefaultData(),
  view: { name: 'home' },
  history: [],
  liveStatus: { state: 'disabled' },
  livePlayers: [],
  update: { state: 'idle' },
  timer: null,
  overlayClosed: false,
  maps: EMPTY_MAPS,
  prompt: null,
  leaderboard: { state: 'out' },
  games: null,
  toasts: [],
  rankUp: null,
  rankUpBigDay: false,
  titleQueue: [],
  mvpWins: null,
  weekWins: null,
  appIcon: { choice: DEFAULT_ICON, custom: null },
  navigate: (v, opts) =>
    set((s) => ({
      view: v,
      history: opts?.replace ? s.history : [...s.history.slice(-30), s.view],
    })),
  back: () =>
    set((s) => {
      const prev = s.history[s.history.length - 1];
      return prev ? { view: prev, history: s.history.slice(0, -1) } : { view: { name: 'home' } };
    }),
  mutate: (fn) => {
    const draft = structuredClone(get().data);
    fn(draft);
    const removed = keepRemovedGames(get().data, draft);
    set({ data: draft });
    scheduleSave();
    // Only how many, to see later when games went away.
    if (removed) window.rlj?.gamesLog?.('games deleted', { games: removed, left: draft.matches.length, page: get().view.name });
  },
  replaceData: (data) => {
    // A backup can be older than the last games: whether they're wanted is asked, not decided.
    data.settings.gamesSince = new Date().toISOString();
    delete data.settings.gamesTold;
    set({ data, view: { name: 'home' }, history: [] });
    scheduleSave();
  },
  toast: (t) => {
    const id = uid();
    set((s) => ({ toasts: [...s.toasts.slice(-3), { ...t, id }] }));
    setTimeout(() => get().dismissToast(id), t.kind === 'error' ? 9000 : 6000);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  showRankUp: (level, bigDay = false) => set({ rankUp: level, rankUpBigDay: bigDay }),
  closeRankUp: () => set({ rankUp: null, rankUpBigDay: false }),
  showTitles: (titles) => set((s) => ({ titleQueue: [...s.titleQueue, ...titles.filter((t) => !s.titleQueue.some((q) => q.id === t.id))] })),
  closeTitle: (all = false) => set((s) => ({ titleQueue: all ? [] : s.titleQueue.slice(1) })),
}));

// Durations everywhere follow Settings → Appearance → Times. Runs before React re-renders.
useStore.subscribe((s, prev) => {
  if (s.data.settings.timeFormat !== prev.data.settings.timeFormat) setTimeFormat(s.data.settings.timeFormat);
  // 1.40: the ranks' names, colours and emblems (the journal's own or Rocket League's).
  setRankStyle(wantedRankStyle(s.data));
});

export async function loadInitialData() {
  const raw = await window.rlj.loadData();
  const data = raw ? normalizeData(raw) : createDefaultData();
  useStore.setState({ data, loaded: true });
  window.rlj
    .iconGet?.()
    .then((appIcon) => appIcon && useStore.setState({ appIcon }))
    .catch(() => undefined);
}

window.addEventListener('beforeunload', flushSave);

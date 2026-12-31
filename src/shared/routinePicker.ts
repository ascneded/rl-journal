// 1.64: the routines over the game (F4 or a controller shortcut). The app window has the journal, so it says what's in the
// list and starts what's picked; the picker's own page (src/renderer/routinePicker.ts) only shows it.

export interface RoutineRow {
  /** "day:<id>" = one that's on today already, "new:<id>" = a saved one to start. */
  id: string;
  name: string;
  /** "6 items · 1h 15m", "2 of 6 done · 25m of 1h 15m" */
  sub: string;
  /** Not finished yet today: it goes on where it was. */
  resume: boolean;
  /** Finished today already. */
  done?: boolean;
  /** How far it is (0-1), for one that isn't finished yet. */
  progress?: number;
  /** What the button does: "Start", "Resume: Air dribble · 7:43 left". */
  action: string;
  items: { name: string; value: string; done: boolean; next: boolean; color?: string }[];
}

export interface RoutinePickerState {
  rows: RoutineRow[];
  /** Why nothing can be started. */
  blocked?: string;
  /** Starting this row stops a timer that isn't logged: pressing start again is yes. */
  question?: { id: string; title: string; body: string };
  /** Names of the controller's buttons, when there is one. */
  pad?: { go: string; close: string };
}

// 1.51: every update so far and, in short, what it did (the Updates page). Versions after the last one written here come
// from release-notes/v<version>.md by themselves: the bold start of each point and its first sentence. A line
// "<!-- 2026-12-28 Ascend -->" (or Skully) in that file gives it a date and says who made it.

/** Who makes the updates: Ascend is ascneded on GitHub, Skully is GAGBI123. */
export type Maker = 'Ascend' | 'Skully';

export interface Update {
  version: string;
  /** YYYY-MM-DD; unknown for an update whose notes don't say. */
  date?: string;
  /** Between 1.10.3 and 1.48 there were two apps with version numbers of their own. */
  app?: 'classic' | 'newpath';
  /** Who published it (1.59); unknown when its notes don't say. */
  by?: Maker;
  changes: string[];
}

// One app: Skully's until 1.10.2, both since 1.49.0 (the two written here are Ascend's).
const both = (version: string, date: string, ...changes: string[]): Update => ({ version, date, by: compareVersions(version, '1.10.2') <= 0 ? 'Skully' : 'Ascend', changes });
const classic = (version: string, date: string, ...changes: string[]): Update => ({ version, date, app: 'classic', by: 'Skully', changes });
const newpath = (version: string, date: string, ...changes: string[]): Update => ({ version, date, app: 'newpath', by: 'Ascend', changes });

const WRITTEN: Update[] = [
  both('1.50.0', '2026-12-27', 'MVP of the day on the leaderboard, with a reward and a crown', 'Tidier leaderboard: 7-day averages first, All time counts from Rocket League season 25'),
  both('1.49.0', '2026-12-27', 'RL Journal and RL Journal NewPath became one app, with everything from both'),

  newpath('1.48.0', '2026-12-27', 'Close the timer overlay with ✕ or a shortcut, and bring it back'),
  newpath('1.47.1', '2026-12-27', 'Sharper Ascended and Kami! emblems'),
  newpath('1.46.0', '2026-12-27', 'New purple Journeyman emblem'),
  newpath('1.45.4', '2026-12-27', 'You stay in the game when a routine moves on, and timers no longer pop up over it'),
  classic('1.46.0', '2026-12-26', 'Player profiles, friends by RL Journal name and averages on the leaderboard'),
  newpath('1.45.2', '2026-12-26', 'The season average is your total divided by the days of the season so far'),
  newpath('1.45.1', '2026-12-26', 'Clearer names for the averages on the leaderboard'),
  newpath('1.45.0', '2026-12-26', 'Leaderboard: training and ranked games a day, over 7 days and the season'),
  classic('1.44.0', '2026-12-26', 'The shared leaderboard, together with NewPath'),
  newpath('1.44.0', '2026-12-26', 'Add friends by their RL Journal name and see all your games together', 'Open other players’ profiles from the leaderboard'),
  newpath('1.43.0', '2026-12-26', 'The leaderboard: join with Discord and compare rank, training and ranked games'),
  newpath('1.42.0', '2026-12-25', 'Heavier logos for the Rocket League look of the ranks (in testing)'),
  newpath('1.41.0', '2026-12-25', 'New logos for the Rocket League look of the ranks (in testing)'),
  newpath('1.40.0', '2026-12-25', 'A Rocket League look for the ranks (in testing)'),
  classic('1.40.0', '2026-12-25', 'Add 5 minutes to a routine’s last training before the next one starts', 'A training you stop or skip early stays to do', 'Pausing outside of the game works in more setups on Linux', 'The Friends page and rank changes from NewPath'),
  newpath('1.39.0', '2026-12-25', 'A bar that shows what you need to keep Kami!'),
  newpath('1.38.2', '2026-12-25', 'The top three ranks are a little easier to keep'),
  newpath('1.38.1', '2026-12-25', 'Keeping a rank from Passionate up needs ranked games too', 'New ranks are protected for a shorter time'),
  newpath('1.37.0', '2026-12-25', 'The top three ranks are harder to reach, with a progress bar once you’re halfway'),
  newpath('1.36.0', '2026-12-25', 'Grinder is now called Warrior'),
  newpath('1.35.0', '2026-12-24', 'A secret bar for Possessed when you’re almost there'),
  newpath('1.34.0', '2026-12-24', 'The bar to the next rank starts empty after a rank up'),
  newpath('1.33.0', '2026-12-24', 'Choose a friend once for a whole session or day of private matches'),
  newpath('1.32.0', '2026-12-24', 'Friends page: your score against each friend in private matches'),
  classic('1.32.0', '2026-12-23', 'A timer you start in the app waits until you’re in the game', 'Shorter Statistics page, new rank rules and minutes only on the day page, from NewPath'),
  newpath('1.31.1', '2026-12-23', 'Training time on the day page in minutes only, if you want'),
  newpath('1.30.0', '2026-12-23', 'Simpler text export and a shorter Statistics page'),
  newpath('1.29.0', '2026-12-23', 'The timer pauses when you leave Rocket League (Windows)'),
  classic('1.28.1', '2026-12-22', 'The extra buttons of the GameSir Tarantula 8K work as shortcuts on Linux'),
  classic('1.28.0', '2026-12-22', 'Profile, ranks, titles and the overlay size from NewPath', 'Game logging and Free Play tracking work again on Linux'),
  newpath('1.28.0', '2026-12-22', 'Passionate and Grinder need more ranked games'),
  newpath('1.27.1', '2026-12-22', 'Titles spell out the season'),
  newpath('1.27.0', '2026-12-22', 'Season titles for holding a top rank, with a “New item” screen'),
  newpath('1.26.0', '2026-12-22', 'What the top three ranks take is a secret now', 'Journeyman can be lost, and has a diamond emblem'),
  newpath('1.25.0', '2026-12-22', 'A new rank: Journeyman'),
  newpath('1.24.0', '2026-12-22', 'Ranked games count toward the higher ranks'),
  newpath('1.23.1', '2026-12-22', 'New words on the rank-up screen'),
  newpath('1.23.0', '2026-12-22', 'Simpler Ranks page: only your training average'),
  newpath('1.22.0', '2026-12-22', 'A rank won with one big day is only safe for a day'),
  newpath('1.21.0', '2026-12-22', 'The bell tells you how close the next rank is'),
  newpath('1.20.0', '2026-12-22', 'Your rank in the top bar, and a bar to the next one on your day', 'New Passionate and Grinder emblems'),
  newpath('1.19.3', '2026-12-22', 'New wings for Kami!'),
  newpath('1.19.2', '2026-12-22', 'New wings for Ascended, and a redrawn Kami! medal'),
  newpath('1.19.1', '2026-12-22', 'A Congratulations screen when you rank up', 'New Possessed, Ascended and Kami! emblems'),
  newpath('1.18.1', '2026-12-22', 'Win a rank back on the same day', 'New Possessed emblem'),
  newpath('1.18.0', '2026-12-22', 'Easier first ranks, and top ranks that are harder to keep'),
  newpath('1.17.1', '2026-12-22', 'Ranks: climb with timed training and ranked games'),
  classic('1.12.0', '2026-12-22', 'Pause, finish and skip with your controller', 'The timer pauses while you’re out of the game', 'Paused timers flash'),
  classic('1.11.2', '2026-12-22', 'Skip a training in a routine: it comes back at the end', 'The map picker opens over a fullscreen game on Linux'),
  classic('1.11.1', '2026-12-21', 'Change the start and end date of a season'),
  classic('1.11.0', '2026-12-21', 'Workshop maps, with a picker in game and a map for each training', 'Offers to track Free Play after a minute'),
  classic('1.10.3', '2026-12-17', 'Game logging turns itself back on after a Rocket League update'),
  newpath('1.16.1', '2026-12-11', 'Type how much time to add to a finished timer'),
  newpath('1.16.0', '2026-12-11', 'Your profile picture in the top corner'),
  newpath('1.15.0', '2026-12-11', 'Profile page: picture, name and hours for every training'),
  newpath('1.14.0', '2026-12-11', 'Overlay size from 0% to 400%'),
  newpath('1.13.0', '2026-12-09', 'More time on a finished timer', 'New app icon, and the overlay size in %'),
  newpath('1.12.0', '2026-12-09', 'Change the size of the in-game timer', 'New app icon'),
  newpath('1.11.0', '2026-12-09', 'The app is called RL Journal NewPath'),
  newpath('1.10.3', '2026-12-09', 'NewPath starts, with updates of its own'),

  both('1.10.2', '2026-11-27', 'The latest games are at the top'),
  both('1.10.1', '2026-11-27', 'Shorter game lists: only the time, and Forfeit for games left early'),
  both('1.10.0', '2026-11-26', 'Open an entry to see each game or session, with its own notes'),
  both('1.9.1', '2026-11-26', 'Sort the day’s games', 'Amounts of a routine on the overlay', 'A routine’s next training waits until you start it'),
  both('1.9.0', '2026-11-26', 'Settings in tabs, and durations in days or hours', 'The overlay shows on Linux with Wayland'),
  both('1.8.0', '2026-11-26', 'Games kept apart per account', 'A recap when a season ends', 'Seasons as text files'),
  both('1.7.1', '2026-11-26', 'Fixed game scores that were too high'),
  both('1.7.0', '2026-11-26', 'New look with your own colors and app icon', 'Delete a single game; cancelled matches aren’t logged', 'About page'),
  both('1.6.0', '2026-11-25', 'End the day yourself instead of at midnight', 'Move entries to another day'),
  both('1.5.1', '2026-11-25', 'Fixed routine time that was counted twice'),
  both('1.5.0', '2026-11-25', 'Amounts and stopwatches in routines'),
  both('1.4.0', '2026-11-25', 'Training routines', 'Pick your own shortcuts', 'Rocket League’s seasons are suggested when you add one'),
  both('1.3.0', '2026-11-25', 'Stopwatch', 'Days can be cleared, but not deleted in the middle of a season'),
  both('1.2.2', '2026-11-25', 'Hide your record on a day', 'Pause the timer in game with a shortcut'),
  both('1.2.0', '2026-11-25', 'Training timer with an in-game overlay', 'Sections inside sections'),
  both('1.1.0', '2026-11-25', 'Ranked, casual and Honor Duel games log themselves, and your account is recognized', 'Linux version and automatic updates'),
  both('1.0.0', '2026-11-25', 'The first version: seasons, a daily log, statistics and game logging'),
];

export function compareVersions(a: string, b: string): number {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/** The points of a release-notes file, in short. */
export function briefNotes(markdown: string): string[] {
  const out: string[] = [];
  for (const line of markdown.replace(/\r/g, '').split('\n')) {
    const point = /^[-*] +(.+)/.exec(line)?.[1];
    if (!point) continue; // headings, and points inside points
    const bold = /^\*\*(.+?)\*\*[:.]?\s*(.*)$/.exec(point);
    const plain = (s: string) => s.replace(/\*\*|`/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim();
    const sentence = (s: string) => /^.*?[.!?](?=\s|$)/.exec(s)?.[0].replace(/\.$/, '') ?? s;
    if (!bold) {
      out.push(sentence(plain(point)));
      continue;
    }
    const head = plain(bold[1]).replace(/[:.]$/, '');
    const more = sentence(plain(bold[2]));
    // A heading that says it all stands alone; a short one ("Free Play tracking") gets its first sentence.
    out.push(head.split(' ').length <= 5 && more && head.length + more.length < 130 ? `${head}: ${more[0].toLowerCase() === more[0] ? more : more[0].toLowerCase() + more.slice(1)}` : head);
  }
  return out;
}

const files = import.meta.glob('../../../release-notes/v*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/** Updates newer than the list above, from their release notes (files: path → text). */
export function newerUpdates(notes: Record<string, string>, after = WRITTEN[0].version): Update[] {
  return Object.entries(notes)
    .map(([path, text]): Update | null => {
      const version = /v(\d+\.\d+\.\d+)\.md$/.exec(path)?.[1];
      if (!version || compareVersions(version, after) <= 0) return null;
      const [, date, by] = /<!--\s*(\d{4}-\d{2}-\d{2})(?:\s+(Ascend|Skully))?\s*-->/.exec(text) ?? [];
      return { version, ...(date ? { date } : {}), ...(by ? { by: by as Maker } : {}), changes: briefNotes(text) };
    })
    .filter((u): u is Update => !!u && u.changes.length > 0)
    .sort((a, b) => compareVersions(b.version, a.version));
}

/** Every update, the newest first. */
export const UPDATES: Update[] = [...newerUpdates(files), ...WRITTEN];

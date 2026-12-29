-- The shared leaderboard's database (Cloudflare D1). Applied by .github/workflows/leaderboard.yml; safe to run again.
-- To hide a cheater or a bad name, run in the D1 console: UPDATE players SET hidden = 1 WHERE name = 'their name';
CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY, -- Discord id
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  level INTEGER NOT NULL DEFAULT 1,
  hidden INTEGER NOT NULL DEFAULT 0,
  joined_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  -- Totals, worked out again whenever the player sends something, so the board only reads one row per player.
  minutes INTEGER NOT NULL DEFAULT 0,
  games INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  losses INTEGER NOT NULL DEFAULT 0,
  season INTEGER NOT NULL DEFAULT 0,
  s_minutes INTEGER NOT NULL DEFAULT 0,
  s_games INTEGER NOT NULL DEFAULT 0,
  s_wins INTEGER NOT NULL DEFAULT 0,
  s_losses INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS days (
  player_id TEXT NOT NULL,
  date TEXT NOT NULL,
  minutes INTEGER NOT NULL,
  games INTEGER NOT NULL,
  wins INTEGER NOT NULL,
  losses INTEGER NOT NULL,
  PRIMARY KEY (player_id, date)
) WITHOUT ROWID;
-- 1.44: what a player shows on their profile. Apart from `players`, so the board never reads the pictures.
CREATE TABLE IF NOT EXISTS profiles (player_id TEXT PRIMARY KEY, picture TEXT, title TEXT, activities TEXT NOT NULL);
-- 1.44: the Rocket League accounts players connected, as hashes, and a random id friends keep (never the Discord id).
CREATE TABLE IF NOT EXISTS accounts (account TEXT PRIMARY KEY, player_id TEXT NOT NULL) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS accounts_player ON accounts (player_id);
CREATE TABLE IF NOT EXISTS tags (player_id TEXT PRIMARY KEY, tag TEXT NOT NULL UNIQUE);
-- 1.50: the MVP of each day, decided once when the day is over everywhere (so a day changed later takes nothing away).
CREATE TABLE IF NOT EXISTS mvps (date TEXT PRIMARY KEY, player_id TEXT NOT NULL, minutes INTEGER NOT NULL, games INTEGER NOT NULL) WITHOUT ROWID;
-- 1.52: the day each player is on and, when it ends by itself, at what moment. The MVP is decided once everyone has ended the day.
CREATE TABLE IF NOT EXISTS open_days (player_id TEXT PRIMARY KEY, date TEXT NOT NULL, ends INTEGER) WITHOUT ROWID;
-- 1.53: the games of players who show their profile, so two of them find the ones both logged. `game` is a hash of the
-- game's own id, `account` the start of a hash of the account it was played on.
CREATE TABLE IF NOT EXISTS games (
  game TEXT NOT NULL,
  player_id TEXT NOT NULL,
  account TEXT,
  team INTEGER, -- 0 = blue, 1 = orange
  solo INTEGER NOT NULL, -- 1 = no teammate, as far as the journal can tell
  PRIMARY KEY (game, player_id)
) WITHOUT ROWID;
-- 1.57: the MVP of each week (its Monday), decided once like the MVP of the day.
CREATE TABLE IF NOT EXISTS week_mvps (week TEXT PRIMARY KEY, player_id TEXT NOT NULL, minutes INTEGER NOT NULL, games INTEGER NOT NULL, days INTEGER NOT NULL) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS week_mvps_player ON week_mvps (player_id);
CREATE INDEX IF NOT EXISTS games_player ON games (player_id);
CREATE INDEX IF NOT EXISTS mvps_player ON mvps (player_id);
CREATE INDEX IF NOT EXISTS days_date ON days (date);
-- 1.50: All time counts from season 25 (LB_FROM in src/shared/leaderboard.ts), also for players who don't send anything new.
UPDATE players SET (minutes, games, wins, losses) =
  (SELECT COALESCE(SUM(d.minutes), 0), COALESCE(SUM(d.games), 0), COALESCE(SUM(d.wins), 0), COALESCE(SUM(d.losses), 0)
   FROM days d WHERE d.player_id = players.id AND d.date >= '2026-12-09');
-- 1.60: the title a player chose to show on the leaderboard itself (no row: none).
CREATE TABLE IF NOT EXISTS board_titles (player_id TEXT PRIMARY KEY, title TEXT NOT NULL) WITHOUT ROWID;
-- Only hashes of the sign-in keys are kept.
CREATE TABLE IF NOT EXISTS sessions (key_hash TEXT PRIMARY KEY, discord_id TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS logins (code_hash TEXT PRIMARY KEY, discord_id TEXT NOT NULL, challenge TEXT NOT NULL, expires INTEGER NOT NULL);

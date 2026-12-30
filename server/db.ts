import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

export type DB = DatabaseSync;

const MIGRATIONS: string[] = [
  `
  CREATE TABLE categories (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    icon TEXT NOT NULL,
    color TEXT NOT NULL,
    sort INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE questions (
    id TEXT PRIMARY KEY,
    category_id TEXT NOT NULL REFERENCES categories(id),
    difficulty INTEGER NOT NULL CHECK (difficulty BETWEEN 1 AND 5),
    text TEXT NOT NULL,
    correct TEXT NOT NULL,
    incorrect TEXT NOT NULL,          -- JSON array of 3 strings
    explanation TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'approved',  -- approved | draft | retired
    pack TEXT NOT NULL,
    norm_key TEXT NOT NULL UNIQUE,    -- normalized text, exact-duplicate guard
    content_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX idx_questions_pick ON questions(status, category_id, difficulty);

  CREATE TABLE profiles (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    lifetime_earnings INTEGER NOT NULL DEFAULT 0,
    best_run INTEGER NOT NULL DEFAULT 0,
    runs_played INTEGER NOT NULL DEFAULT 0,
    questions_answered INTEGER NOT NULL DEFAULT 0,
    questions_correct INTEGER NOT NULL DEFAULT 0,
    millionaires INTEGER NOT NULL DEFAULT 0,
    highest_rung INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE category_stats (
    profile_id TEXT NOT NULL REFERENCES profiles(id),
    category_id TEXT NOT NULL,
    answered INTEGER NOT NULL DEFAULT 0,
    correct INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (profile_id, category_id)
  );

  CREATE TABLE seen_questions (
    profile_id TEXT NOT NULL,
    question_id TEXT NOT NULL,
    last_seen_at INTEGER NOT NULL,
    times_seen INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (profile_id, question_id)
  );

  CREATE TABLE runs (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id),
    categories TEXT NOT NULL,         -- JSON array
    started_at INTEGER NOT NULL,
    ended_at INTEGER NOT NULL,
    outcome TEXT NOT NULL,
    cleared INTEGER NOT NULL,
    ladder_winnings INTEGER NOT NULL,
    speed_bonus INTEGER NOT NULL,
    payout INTEGER NOT NULL
  );
  CREATE INDEX idx_runs_profile ON runs(profile_id, ended_at);

  CREATE TABLE run_answers (
    run_id TEXT NOT NULL REFERENCES runs(id),
    idx INTEGER NOT NULL,
    question_id TEXT NOT NULL,
    correct INTEGER NOT NULL,
    timed_out INTEGER NOT NULL,
    elapsed_ms INTEGER NOT NULL,
    PRIMARY KEY (run_id, idx)
  );

  CREATE TABLE question_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    question_id TEXT NOT NULL,
    profile_id TEXT,
    reason TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  `,
  `
  ALTER TABLE profiles ADD COLUMN fastest_ms INTEGER;
  ALTER TABLE profiles ADD COLUMN best_lightning_streak INTEGER NOT NULL DEFAULT 0;
  `,
  `
  -- One key per device, so a profile can be used on several devices.
  CREATE TABLE profile_tokens (
    token_hash TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id),
    label TEXT,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER
  );
  CREATE INDEX idx_profile_tokens_profile ON profile_tokens(profile_id);
  INSERT INTO profile_tokens (token_hash, profile_id, label, created_at)
    SELECT token_hash, id, 'first device', created_at FROM profiles;

  -- Short-lived, single-use codes for linking a new device.
  CREATE TABLE link_codes (
    code TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id),
    expires_at INTEGER NOT NULL
  );

  ALTER TABLE runs ADD COLUMN mode TEXT NOT NULL DEFAULT 'solo';
  ALTER TABLE runs ADD COLUMN room TEXT;
  `,
  `
  -- Names are how players find their account again, so they're unique (case-insensitive, app-enforced).
  CREATE INDEX idx_profiles_name ON profiles(name COLLATE NOCASE);
  -- Admins can approve sign-ins for anyone (the "I lost every device" safety net).
  ALTER TABLE profiles ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;

  -- "Sign in as Josh" from a new device, approved on one of Josh's devices or by an admin.
  CREATE TABLE signin_requests (
    id TEXT PRIMARY KEY,
    secret_hash TEXT NOT NULL,      -- only the requesting device knows the secret
    profile_id TEXT NOT NULL REFERENCES profiles(id),
    device TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',  -- pending | approved | denied | used
    decided_by TEXT
  );
  CREATE INDEX idx_signin_pending ON signin_requests(profile_id, status);
  `,
  `
  -- Name + 4-digit PIN replaces link codes and device-approval sign-ins.
  -- Wrong-PIN lockouts are tracked per (account, connection) in memory, never on the account itself,
  -- so nobody can lock someone else out by guessing their PIN.
  ALTER TABLE profiles ADD COLUMN pin_hash TEXT;            -- "salt:scrypt-hash", null until the player sets one
  DROP TABLE signin_requests;
  DROP TABLE link_codes;
  `,
  `
  -- Difficulty learned from how often players actually get a question right (null = not enough data).
  ALTER TABLE questions ADD COLUMN learned_difficulty INTEGER;
  DROP INDEX idx_questions_pick;
  CREATE INDEX idx_questions_pick ON questions(status, category_id, COALESCE(learned_difficulty, difficulty));
  `,
  `
  -- Shop: a spendable balance (lifetime earnings stays a score and never goes down).
  ALTER TABLE profiles ADD COLUMN balance INTEGER NOT NULL DEFAULT 0;
  UPDATE profiles SET balance = lifetime_earnings;
  ALTER TABLE profiles ADD COLUMN equip_name TEXT;
  ALTER TABLE profiles ADD COLUMN equip_title TEXT;
  ALTER TABLE profiles ADD COLUMN equip_frame TEXT;
  ALTER TABLE profiles ADD COLUMN equip_icon TEXT;
  CREATE TABLE inventory (
    profile_id TEXT NOT NULL REFERENCES profiles(id),
    item_id TEXT NOT NULL,
    acquired_at INTEGER NOT NULL,
    source TEXT NOT NULL,            -- shop | case
    PRIMARY KEY (profile_id, item_id)
  );
  CREATE TABLE case_openings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id TEXT NOT NULL REFERENCES profiles(id),
    case_id TEXT NOT NULL,
    item_id TEXT NOT NULL,
    rarity TEXT NOT NULL,
    duplicate INTEGER NOT NULL,
    opened_at INTEGER NOT NULL
  );
  `,
  `
  -- Profile pictures, already resized by the client. avatar_at doubles as a cache-busting version.
  CREATE TABLE avatars (
    profile_id TEXT PRIMARY KEY REFERENCES profiles(id),
    mime TEXT NOT NULL,
    data BLOB NOT NULL
  );
  ALTER TABLE profiles ADD COLUMN avatar_at INTEGER;
  `,
  `
  -- The sign-in name (profiles.name) never changes; this is the name everyone sees. Null = same as name.
  ALTER TABLE profiles ADD COLUMN display_name TEXT;
  `,
  `
  -- Lifelines bought in the shop, used up one at a time during runs.
  CREATE TABLE lifelines (
    profile_id TEXT NOT NULL REFERENCES profiles(id),
    kind TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 0 CHECK (count >= 0),
    PRIMARY KEY (profile_id, kind)
  );
  `,
  `
  -- Win effect (plays on correct answers), from the Ball Knower Case.
  ALTER TABLE profiles ADD COLUMN equip_fx TEXT;
  `,
  `
  -- Free cases: one random case for every 10 million-dollar wins, opened whenever the player likes.
  CREATE TABLE case_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id TEXT NOT NULL REFERENCES profiles(id),
    case_id TEXT NOT NULL,
    granted_at INTEGER NOT NULL
  );
  CREATE INDEX idx_case_tokens_profile ON case_tokens(profile_id);
  -- Runs that got past the $10K question (every 10 drops a free Spectrum Case).
  ALTER TABLE profiles ADD COLUMN deep_runs INTEGER NOT NULL DEFAULT 0;
  `,
  `
  -- One-time backfill: count runs past $10K from history and hand out the free cases already earned
  -- (a Spectrum Case per 10 runs past $10K, a random case per 100 runs played).
  UPDATE profiles SET deep_runs = (SELECT COUNT(*) FROM runs r WHERE r.profile_id = profiles.id AND r.cleared >= 5);
  WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM k WHERE i < 1000)
  INSERT INTO case_tokens (profile_id, case_id, granted_at)
    SELECT p.id, 'names', CAST(strftime('%s', 'now') AS INTEGER) * 1000 FROM profiles p JOIN k ON k.i <= p.deep_runs / 10;
  WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM k WHERE i < 1000)
  INSERT INTO case_tokens (profile_id, case_id, granted_at)
    SELECT p.id, CASE ABS(RANDOM()) % 3 WHEN 0 THEN 'vault' WHEN 1 THEN 'ballknower' ELSE 'names' END, CAST(strftime('%s', 'now') AS INTEGER) * 1000
    FROM profiles p JOIN k ON k.i <= p.runs_played / 100;
  `,
  `
  -- One-time backfill: a free premium case for every rank above Novice already reached.
  WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM k WHERE i < 20),
  reached(id, n) AS (
    SELECT id, (lifetime_earnings >= 25000) + (lifetime_earnings >= 100000) + (lifetime_earnings >= 500000) + (lifetime_earnings >= 1000000)
      + (lifetime_earnings >= 5000000) + (lifetime_earnings >= 10000000) + (lifetime_earnings >= 50000000) + (lifetime_earnings >= 100000000)
    FROM profiles
  )
  INSERT INTO case_tokens (profile_id, case_id, granted_at)
    SELECT r.id, CASE ABS(RANDOM()) % 2 WHEN 0 THEN 'vault' ELSE 'ballknower' END, CAST(strftime('%s', 'now') AS INTEGER) * 1000
    FROM reached r JOIN k ON k.i <= r.n;
  `,
  `
  -- Daily Mystery: one row per player per day.
  CREATE TABLE mystery_plays (
    profile_id TEXT NOT NULL REFERENCES profiles(id),
    day TEXT NOT NULL,              -- YYYY-MM-DD, Central time
    guesses TEXT NOT NULL,          -- JSON array of names
    solved INTEGER NOT NULL DEFAULT 0,
    reward INTEGER NOT NULL DEFAULT 0,
    finished_at INTEGER,
    PRIMARY KEY (profile_id, day)
  );
  `,
  `
  -- Rank titles: give everyone the title of every rank they've already reached.
  WITH t(id, min) AS (VALUES ('title-rank-novice', 0), ('title-rank-quick-study', 25000), ('title-rank-scholar', 100000), ('title-rank-savant', 500000), ('title-rank-polymath', 1000000), ('title-rank-sage', 5000000), ('title-rank-genius', 10000000), ('title-rank-grandmaster', 50000000), ('title-rank-trivia-royalty', 100000000), ('title-rank-mindvault-champion', 1000000000))
  INSERT OR IGNORE INTO inventory (profile_id, item_id, acquired_at, source)
    SELECT p.id, t.id, CAST(strftime('%s', 'now') AS INTEGER) * 1000, 'rank'
    FROM profiles p JOIN t ON p.lifetime_earnings >= t.min;
  `,
  `
  -- Ranks were re-spaced (Quick Study $100K ... Mindvault Champion $1B). Take back rank titles above a
  -- player's new rank (they're earned again, with their case, on the way back up) and unequip them.
  WITH t(id, min) AS (VALUES ('title-rank-quick-study', 100000), ('title-rank-scholar', 1500000), ('title-rank-savant', 5000000),
    ('title-rank-polymath', 15000000), ('title-rank-sage', 40000000), ('title-rank-genius', 100000000), ('title-rank-grandmaster', 250000000),
    ('title-rank-trivia-royalty', 500000000), ('title-rank-mindvault-champion', 1000000000))
  DELETE FROM inventory WHERE source = 'rank' AND EXISTS (
    SELECT 1 FROM t JOIN profiles p ON p.id = inventory.profile_id WHERE t.id = inventory.item_id AND p.lifetime_earnings < t.min);
  UPDATE profiles SET equip_title = NULL
    WHERE equip_title LIKE 'title-rank-%' AND NOT EXISTS (SELECT 1 FROM inventory i WHERE i.profile_id = profiles.id AND i.item_id = profiles.equip_title);
  `,
  `
  -- Ranks re-spaced again (Quick Study $500K, Scholar $1M ... Trivia Royalty $750M): rank titles follow.
  WITH t(id, min) AS (VALUES ('title-rank-novice', 0), ('title-rank-quick-study', 500000), ('title-rank-scholar', 1000000), ('title-rank-savant', 5000000), ('title-rank-polymath', 25000000), ('title-rank-sage', 100000000), ('title-rank-genius', 250000000), ('title-rank-grandmaster', 500000000), ('title-rank-trivia-royalty', 750000000), ('title-rank-mindvault-champion', 1000000000))
  DELETE FROM inventory WHERE source = 'rank' AND EXISTS (
    SELECT 1 FROM t JOIN profiles p ON p.id = inventory.profile_id WHERE t.id = inventory.item_id AND p.lifetime_earnings < t.min);
  WITH t(id, min) AS (VALUES ('title-rank-novice', 0), ('title-rank-quick-study', 500000), ('title-rank-scholar', 1000000), ('title-rank-savant', 5000000), ('title-rank-polymath', 25000000), ('title-rank-sage', 100000000), ('title-rank-genius', 250000000), ('title-rank-grandmaster', 500000000), ('title-rank-trivia-royalty', 750000000), ('title-rank-mindvault-champion', 1000000000))
  INSERT OR IGNORE INTO inventory (profile_id, item_id, acquired_at, source)
    SELECT p.id, t.id, CAST(strftime('%s', 'now') AS INTEGER) * 1000, 'rank' FROM profiles p JOIN t ON p.lifetime_earnings >= t.min;
  UPDATE profiles SET equip_title = NULL
    WHERE equip_title LIKE 'title-rank-%' AND NOT EXISTS (SELECT 1 FROM inventory i WHERE i.profile_id = profiles.id AND i.item_id = profiles.equip_title);
  `,
  `
  -- Questions written by players, waiting for review.
  CREATE TABLE question_submissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id TEXT NOT NULL REFERENCES profiles(id),
    category_id TEXT NOT NULL,
    text TEXT NOT NULL,
    correct TEXT NOT NULL,
    incorrect TEXT NOT NULL,
    explanation TEXT NOT NULL DEFAULT '',
    difficulty INTEGER NOT NULL DEFAULT 3,
    status TEXT NOT NULL DEFAULT 'pending',   -- pending | approved | rejected
    created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_submissions_status ON question_submissions(status);
  `,
  `
  -- Friends (one row per pair; requester asked addressee) and 1v1 VS matches.
  CREATE TABLE friends (
    requester TEXT NOT NULL REFERENCES profiles(id),
    addressee TEXT NOT NULL REFERENCES profiles(id),
    status TEXT NOT NULL DEFAULT 'pending',   -- pending | accepted
    created_at INTEGER NOT NULL,
    PRIMARY KEY (requester, addressee)
  );
  CREATE INDEX idx_friends_addressee ON friends(addressee);
  CREATE TABLE vs_matches (
    id TEXT PRIMARY KEY,
    challenger TEXT NOT NULL REFERENCES profiles(id),
    opponent TEXT NOT NULL REFERENCES profiles(id),
    wager INTEGER NOT NULL DEFAULT 0,
    categories TEXT NOT NULL,
    questions TEXT NOT NULL,                  -- JSON: the same 10 question ids for both players
    status TEXT NOT NULL,                     -- pending | active | done | declined | cancelled
    created_at INTEGER NOT NULL,
    accepted_at INTEGER,
    finished_at INTEGER,
    winner TEXT                               -- null on a tie
  );
  CREATE INDEX idx_vs_players ON vs_matches(challenger, opponent, status);
  CREATE TABLE vs_answers (
    match_id TEXT NOT NULL REFERENCES vs_matches(id),
    profile_id TEXT NOT NULL,
    idx INTEGER NOT NULL,
    question_id TEXT NOT NULL,
    answers TEXT NOT NULL,                    -- this player's shuffled order
    correct_index INTEGER NOT NULL,
    opens_at INTEGER NOT NULL,
    deadline INTEGER NOT NULL,
    answered_at INTEGER,
    choice INTEGER,
    correct INTEGER NOT NULL DEFAULT 0,
    points INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (match_id, profile_id, idx)
  );
  `,
  `
  -- A rating set by hand in-game (trusted raters): wins over learned difficulty and votes.
  ALTER TABLE questions ADD COLUMN rated_difficulty INTEGER;
  `,
  `
  -- Answer effects (red & gold) get their own slot, so you can wear one alongside a win effect.
  ALTER TABLE profiles ADD COLUMN equip_answer TEXT;
  UPDATE profiles SET equip_answer = equip_fx, equip_fx = NULL WHERE equip_fx IN ('fx-lightning', 'fx-kaboom', 'fx-golden', 'fx-cannon', 'fx-fireworks', 'fx-champagne');
  `,
  `
  -- Mystery Trail: one wagon per player per week.
  CREATE TABLE trail_runs (
    profile_id TEXT NOT NULL REFERENCES profiles(id),
    week INTEGER NOT NULL,
    joined_day INTEGER NOT NULL,
    paid_day INTEGER NOT NULL,      -- last day whose leg has been paid for
    food INTEGER NOT NULL,
    water INTEGER NOT NULL,
    status TEXT NOT NULL,           -- alive | dead | arrived
    died_day INTEGER,
    correct INTEGER NOT NULL DEFAULT 0,
    earned INTEGER NOT NULL DEFAULT 0,
    log TEXT NOT NULL,              -- JSON: one entry per day played or missed
    cur TEXT,                       -- JSON: today's leg in progress
    created_at INTEGER NOT NULL,
    PRIMARY KEY (profile_id, week)
  );
  CREATE INDEX trail_runs_week ON trail_runs(week);
  `,
  `
  -- The trail becomes a road trip: water becomes gas. Plus passport stamps, the daily road streak and tow trucks.
  ALTER TABLE trail_runs RENAME COLUMN water TO fuel;
  UPDATE trail_runs SET log = replace(log, '"water":', '"fuel":');
  ALTER TABLE trail_runs ADD COLUMN towed INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE trail_stamps (
    profile_id TEXT NOT NULL REFERENCES profiles(id),
    country TEXT NOT NULL,
    first_at INTEGER NOT NULL,
    visits INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (profile_id, country)
  );
  CREATE TABLE trail_streaks (
    profile_id TEXT PRIMARY KEY REFERENCES profiles(id),
    streak INTEGER NOT NULL,
    best INTEGER NOT NULL,
    last_day INTEGER NOT NULL      -- trail day number (week * 7 + day) of the last leg finished
  );
  `,
  `
  -- Per wrong answer: why it isn't right, as JSON {answer: note}.
  ALTER TABLE questions ADD COLUMN wrong_notes TEXT NOT NULL DEFAULT '';
  CREATE INDEX idx_questions_answer ON questions(category_id, correct);
  `,
  `
  CREATE TABLE blocks (
    blocker TEXT NOT NULL REFERENCES profiles(id),
    blocked TEXT NOT NULL REFERENCES profiles(id),
    PRIMARY KEY (blocker, blocked)
  );
  CREATE TABLE player_reports (
    reporter TEXT NOT NULL REFERENCES profiles(id),
    reported TEXT NOT NULL REFERENCES profiles(id),
    reason TEXT NOT NULL,
    name_then TEXT NOT NULL,   -- names can be changed afterwards
    created_at INTEGER NOT NULL,
    PRIMARY KEY (reporter, reported, reason)
  );
  `,
  `ALTER TABLE profiles ADD COLUMN banned_at INTEGER;`,
  `CREATE TABLE apple_ids (sub TEXT PRIMARY KEY, profile_id TEXT NOT NULL UNIQUE REFERENCES profiles(id), created_at INTEGER NOT NULL);`,
  // The owner is flagged by row, not by name: a freed-up name must not inherit the job.
  // (The column is left over from an old sign-in design, so reset it.)
  `UPDATE profiles SET is_admin = (name = 'Jah' COLLATE NOCASE);`,
  `
  -- So unblocking can give back the friendship that blocking removed.
  ALTER TABLE blocks ADD COLUMN was_friends INTEGER NOT NULL DEFAULT 0;
  `,
  // iPhones to notify about co-op invites.
  `
  CREATE TABLE push_tokens (
    token TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    updated_at INTEGER NOT NULL
  );
  `,
  // Things the owner gave a player, so their app can tell them.
  `
  CREATE TABLE gifts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    seen INTEGER NOT NULL DEFAULT 0
  );
  `,
  // VS stakes are gone (the winner earns a prize instead): hand back anything still held.
  `
  UPDATE profiles SET balance = balance
    + (SELECT COALESCE(SUM(wager), 0) FROM vs_matches WHERE challenger = profiles.id AND status IN ('pending', 'active'))
    + (SELECT COALESCE(SUM(wager), 0) FROM vs_matches WHERE opponent = profiles.id AND status = 'active');
  UPDATE vs_matches SET wager = 0 WHERE status IN ('pending', 'active');
  ALTER TABLE vs_matches ADD COLUMN prize INTEGER NOT NULL DEFAULT 0;
  `,
];

export function openDb(file = process.env.MINDVAULT_DB ?? resolve("data/mindvault.db")): DB {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;");
  migrate(db);
  return db;
}

function migrate(db: DB) {
  const version = (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
  for (let v = version; v < MIGRATIONS.length; v++) {
    tx(db, () => {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}

export function tx<T>(db: DB, fn: () => T): T {
  db.exec("BEGIN");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

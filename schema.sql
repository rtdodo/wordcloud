CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  host_key TEXT NOT NULL,
  active_poll_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS polls (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  question TEXT NOT NULL,
  max_per_user INTEGER NOT NULL DEFAULT 3,
  show_results INTEGER NOT NULL DEFAULT 1,
  description TEXT,
  multiple INTEGER NOT NULL DEFAULT 1,
  char_limit INTEGER NOT NULL DEFAULT 25,
  profanity INTEGER NOT NULL DEFAULT 1,
  image TEXT,
  theme TEXT NOT NULL DEFAULT 'a',
  status TEXT NOT NULL DEFAULT 'draft',
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  closed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_polls_event ON polls(event_id, created_at);
CREATE TABLE IF NOT EXISTS answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  poll_id TEXT NOT NULL,
  participant_id TEXT NOT NULL,
  word TEXT NOT NULL,
  norm TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_answers_poll ON answers(poll_id, norm);
CREATE INDEX IF NOT EXISTS idx_answers_pp ON answers(poll_id, participant_id);

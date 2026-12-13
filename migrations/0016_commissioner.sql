-- A new session invalidates work in flight when an admin disables the bot or clears memory.
CREATE TABLE commissioner_groups (
  group_id TEXT PRIMARY KEY REFERENCES groups(id) ON DELETE CASCADE,
  session TEXT NOT NULL
);

-- One possible reply per human mention. Bot authors never join groups or trigger mentions.
CREATE TABLE commissioner_replies (
  id TEXT PRIMARY KEY,
  comment_id TEXT NOT NULL UNIQUE REFERENCES comments(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
  session TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'answered', 'limited', 'unavailable')),
  created_at INTEGER NOT NULL,
  body TEXT,
  group_note TEXT,
  goal_note TEXT
);
CREATE INDEX commissioner_history ON commissioner_replies(group_id, created_at DESC);
CREATE INDEX commissioner_goal_notes ON commissioner_replies(goal_id, created_at DESC);

-- Independent of comment, account and group lifetimes so deletion cannot restore spend.
CREATE TABLE commissioner_usage (
  run_id TEXT NOT NULL,
  round INTEGER NOT NULL,
  group_id TEXT NOT NULL,
  actor TEXT NOT NULL,
  local_day TEXT NOT NULL,
  utc_day TEXT NOT NULL,
  input_tokens INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL,
  PRIMARY KEY(run_id, round)
);
CREATE INDEX commissioner_daily ON commissioner_usage(group_id, local_day);
CREATE INDEX commissioner_global ON commissioner_usage(utc_day);

CREATE TRIGGER commissioner_forget_on_leave AFTER DELETE ON memberships
BEGIN
  UPDATE commissioner_groups SET session = lower(hex(randomblob(16))) WHERE group_id = OLD.group_id;
  UPDATE commissioner_replies SET group_note = NULL, goal_note = NULL WHERE group_id = OLD.group_id;
END;

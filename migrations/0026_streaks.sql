-- Streaks are off until an admin turns them on. New goals then count from their first day.
ALTER TABLE groups ADD COLUMN streaks_enabled INTEGER NOT NULL DEFAULT 0 CHECK (streaks_enabled IN (0, 1));

-- The first day that counts toward streaks in this goal. Null when the goal has none. It stays on past goals, so their
-- final standings do not change when an admin turns streaks off later.
ALTER TABLE goals ADD COLUMN streaks_from TEXT;

-- Set when an activity is added to a goal already under way, or moves to another schedule. Streaks do not ask for it before then.
ALTER TABLE components ADD COLUMN judged_from TEXT;

-- What each member had to log in every day, week and month so far. Unlike goal_totals this cannot be rebuilt:
-- it keeps a member leaving or a goal edit from raising a target that people already reached.
CREATE TABLE streak_targets (
  goal_id TEXT PRIMARY KEY REFERENCES goals(id) ON DELETE CASCADE,
  targets TEXT NOT NULL
);

-- Goes up on every change that could move a score, so saved totals can tell whether they are still right.
ALTER TABLE goals ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;

-- What everyone logged by day, worked out from every log. It counts only while its revision is the goal's own,
-- and `version` is the format the code that wrote it used. Safe to empty at any time.
CREATE TABLE goal_totals (
  goal_id TEXT PRIMARY KEY REFERENCES goals(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  version INTEGER NOT NULL,
  totals TEXT NOT NULL
);

-- Triggers rather than code, so no write can leave the totals behind: not a cascade, a script or an older Worker.
-- A new entry needs none of its own, because it counts for nothing until it has amounts.
CREATE TRIGGER goal_revision_entry_changed AFTER UPDATE OF goal_id, user_id, date, occurred_at, created_at ON entries
BEGIN UPDATE goals SET revision = revision + 1 WHERE id IN (OLD.goal_id, NEW.goal_id); END;
CREATE TRIGGER goal_revision_entry_removed AFTER DELETE ON entries
BEGIN UPDATE goals SET revision = revision + 1 WHERE id = OLD.goal_id; END;

CREATE TRIGGER goal_revision_amount_added AFTER INSERT ON entry_amounts
BEGIN UPDATE goals SET revision = revision + 1 WHERE id = (SELECT goal_id FROM entries WHERE id = NEW.entry_id); END;
CREATE TRIGGER goal_revision_amount_changed AFTER UPDATE ON entry_amounts
BEGIN UPDATE goals SET revision = revision + 1 WHERE id = (SELECT goal_id FROM entries WHERE id = NEW.entry_id); END;
CREATE TRIGGER goal_revision_amount_removed AFTER DELETE ON entry_amounts
BEGIN UPDATE goals SET revision = revision + 1 WHERE id = (SELECT goal_id FROM entries WHERE id = OLD.entry_id); END;

CREATE TRIGGER goal_revision_component_added AFTER INSERT ON components
BEGIN UPDATE goals SET revision = revision + 1 WHERE id = NEW.goal_id; END;
CREATE TRIGGER goal_revision_component_changed AFTER UPDATE ON components
BEGIN UPDATE goals SET revision = revision + 1 WHERE id = NEW.goal_id; END;
CREATE TRIGGER goal_revision_component_removed AFTER DELETE ON components
BEGIN UPDATE goals SET revision = revision + 1 WHERE id = OLD.goal_id; END;

CREATE TRIGGER goal_revision_dates_changed AFTER UPDATE OF start_date, end_date ON goals
BEGIN UPDATE goals SET revision = revision + 1 WHERE id = NEW.id; END;

-- The feed loads a page at a time, newest first.
CREATE INDEX entries_feed ON entries(goal_id, date, occurred_at);

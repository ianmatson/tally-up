-- The Commissioner belongs to the group that has titles. No other group can turn it on.
DELETE FROM commissioner_groups WHERE group_id NOT IN (SELECT group_id FROM achievement_groups);

-- Emails sent per hour, by what they count against: everyone together, one network, or error alerts.
-- Replaces email_budget, which stays until the code that reads it is gone from production.
CREATE TABLE send_budget (
  bucket TEXT NOT NULL,
  hour INTEGER NOT NULL,
  sends INTEGER NOT NULL,
  PRIMARY KEY (bucket, hour)
);

-- Deleting an account looks up its rows in every table that points at it, and the daily limits count
-- a member's recent rows. Without these, both read whole tables.
CREATE INDEX entries_member ON entries(user_id, created_at);
CREATE INDEX comments_member ON comments(user_id, created_at);
CREATE INDEX reactions_member ON reactions(user_id);
CREATE INDEX sessions_member ON sessions(user_id);
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE INDEX groups_owner ON groups(owner_id);
CREATE INDEX group_earned_titles_member ON group_earned_titles(user_id);
-- commissioner_reaction covers only reactions, so deleting an entry could not use it.
CREATE INDEX commissioner_effects_entry ON commissioner_effects(entry_id);

-- Finds a member's last logged day without reading the whole goal, and serves everything entries_goal did.
CREATE INDEX entries_goal_member ON entries(goal_id, user_id, date);
DROP INDEX entries_goal;

-- Who a handle in a log's note meant when the note was saved, as for comments.
-- Removing a member unlinks their mentions without changing the note text.
CREATE TABLE entry_mentions (
  entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  start_offset INTEGER NOT NULL,
  end_offset INTEGER NOT NULL,
  PRIMARY KEY (entry_id, start_offset),
  FOREIGN KEY (group_id, user_id) REFERENCES memberships(group_id, user_id) ON DELETE CASCADE
);
CREATE INDEX entry_mentions_member ON entry_mentions(group_id, user_id);

-- Preserve who a handle meant at posting time. Removing a member unlinks
-- mentions in other people's comments without changing the comment text.
CREATE TABLE comment_mentions (
  comment_id TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  start_offset INTEGER NOT NULL,
  end_offset INTEGER NOT NULL,
  PRIMARY KEY (comment_id, start_offset),
  FOREIGN KEY (group_id, user_id) REFERENCES memberships(group_id, user_id) ON DELETE CASCADE
);
CREATE INDEX comment_mentions_member ON comment_mentions(group_id, user_id);

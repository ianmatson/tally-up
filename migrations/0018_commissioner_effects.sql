-- A reply can own one effect. Removing it, its parent tag, or the group opt-in
-- also removes the effect. Self-awarded badges have no human recipient.
CREATE TABLE commissioner_effects (
  reply_id TEXT PRIMARY KEY REFERENCES commissioner_replies(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL REFERENCES commissioner_groups(group_id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('badge','pin','reaction')),
  user_id TEXT,
  entry_id TEXT REFERENCES entries(id) ON DELETE CASCADE,
  comment_id TEXT REFERENCES comments(id) ON DELETE CASCADE,
  label TEXT,
  color TEXT,
  emoji TEXT,
  expires_at INTEGER,
  FOREIGN KEY (group_id,user_id) REFERENCES memberships(group_id,user_id) ON DELETE CASCADE,
  CHECK (kind != 'pin' OR (comment_id IS NOT NULL AND expires_at IS NOT NULL)),
  CHECK (kind != 'reaction' OR (entry_id IS NOT NULL AND emoji IS NOT NULL)),
  CHECK (kind != 'badge' OR (label IS NOT NULL AND color IS NOT NULL AND emoji IS NOT NULL))
);
CREATE UNIQUE INDEX commissioner_badge ON commissioner_effects(group_id,coalesce(user_id,'')) WHERE kind='badge';
CREATE UNIQUE INDEX commissioner_pin ON commissioner_effects(group_id) WHERE kind='pin';
CREATE UNIQUE INDEX commissioner_reaction ON commissioner_effects(entry_id) WHERE kind='reaction';
CREATE INDEX commissioner_recipient ON commissioner_effects(group_id,user_id);
CREATE INDEX commissioner_pinned_comment ON commissioner_effects(comment_id);

-- A reply can now answer a tag in a log's note, which has no comment to hang
-- off: such a reply names the entry instead. SQLite cannot relax a column in
-- place, and dropping the old table would cascade into the effects and banners
-- that hang off it, so those are set aside and rebuilt around it.
DROP TRIGGER commissioner_forget_on_leave;
CREATE TABLE commissioner_effects_kept AS SELECT * FROM commissioner_effects;
CREATE TABLE commissioner_banners_kept AS SELECT * FROM commissioner_banners;
CREATE TABLE commissioner_dismissals_kept AS SELECT * FROM commissioner_banner_dismissals;
DROP TABLE commissioner_banner_dismissals;
DROP TABLE commissioner_banners;
DROP TABLE commissioner_effects;

-- A reply answers either a tagged comment or the note of an entry, never both,
-- and each of those gets at most one.
CREATE TABLE commissioner_replies_next (
  id TEXT PRIMARY KEY,
  comment_id TEXT UNIQUE REFERENCES comments(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
  session TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'answered', 'limited', 'unavailable')),
  created_at INTEGER NOT NULL,
  body TEXT,
  group_note TEXT,
  goal_note TEXT,
  entry_id TEXT UNIQUE REFERENCES entries(id) ON DELETE CASCADE,
  CHECK ((comment_id IS NULL) <> (entry_id IS NULL))
);
INSERT INTO commissioner_replies_next (id,comment_id,group_id,goal_id,session,status,created_at,body,group_note,goal_note)
  SELECT id,comment_id,group_id,goal_id,session,status,created_at,body,group_note,goal_note FROM commissioner_replies;
DROP TABLE commissioner_replies;
ALTER TABLE commissioner_replies_next RENAME TO commissioner_replies;
CREATE INDEX commissioner_history ON commissioner_replies(group_id, created_at DESC);
CREATE INDEX commissioner_goal_notes ON commissioner_replies(goal_id, created_at DESC);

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
  description TEXT,
  FOREIGN KEY (group_id,user_id) REFERENCES memberships(group_id,user_id) ON DELETE CASCADE,
  CHECK (kind != 'pin' OR (comment_id IS NOT NULL AND expires_at IS NOT NULL)),
  CHECK (kind != 'reaction' OR (entry_id IS NOT NULL AND emoji IS NOT NULL)),
  CHECK (kind != 'badge' OR (label IS NOT NULL AND color IS NOT NULL AND emoji IS NOT NULL))
);
INSERT INTO commissioner_effects (reply_id,group_id,kind,user_id,entry_id,comment_id,label,color,emoji,expires_at,description)
  SELECT reply_id,group_id,kind,user_id,entry_id,comment_id,label,color,emoji,expires_at,description FROM commissioner_effects_kept;
CREATE UNIQUE INDEX commissioner_badge ON commissioner_effects(group_id,coalesce(user_id,'')) WHERE kind='badge';
CREATE UNIQUE INDEX commissioner_pin ON commissioner_effects(group_id) WHERE kind='pin';
CREATE UNIQUE INDEX commissioner_reaction ON commissioner_effects(entry_id) WHERE kind='reaction';
CREATE INDEX commissioner_recipient ON commissioner_effects(group_id,user_id);
CREATE INDEX commissioner_pinned_comment ON commissioner_effects(comment_id);

CREATE TABLE commissioner_banners (
  group_id TEXT PRIMARY KEY REFERENCES commissioner_groups(group_id) ON DELETE CASCADE,
  reply_id TEXT NOT NULL UNIQUE REFERENCES commissioner_replies(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 160)
);
INSERT INTO commissioner_banners (group_id,reply_id,body) SELECT group_id,reply_id,body FROM commissioner_banners_kept;

CREATE TABLE commissioner_banner_dismissals (
  reply_id TEXT NOT NULL REFERENCES commissioner_banners(reply_id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (reply_id, user_id)
);
INSERT INTO commissioner_banner_dismissals (reply_id,user_id) SELECT reply_id,user_id FROM commissioner_dismissals_kept;
CREATE INDEX commissioner_banner_member ON commissioner_banner_dismissals(user_id);

DROP TABLE commissioner_effects_kept;
DROP TABLE commissioner_banners_kept;
DROP TABLE commissioner_dismissals_kept;

CREATE TRIGGER commissioner_forget_on_leave AFTER DELETE ON memberships
BEGIN
  UPDATE commissioner_groups SET session = lower(hex(randomblob(16))) WHERE group_id = OLD.group_id;
  UPDATE commissioner_replies SET group_note = NULL, goal_note = NULL WHERE group_id = OLD.group_id;
END;

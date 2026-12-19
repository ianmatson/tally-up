-- The Commissioner's comments become ordinary rows in `comments`, written by
-- nobody: user_id is NULL. A comment that answers a tag points at it with
-- reply_to. commissioner_replies keeps what is not a comment: the run's status,
-- the notebook pages, and what was tagged, which can now be the note of an
-- entry as well as a comment. A run and the comment it posted share one id.
--
-- SQLite cannot relax a column in place, and dropping a table cascades into
-- everything that hangs off it, so the dependants are set aside and rebuilt.
DROP TRIGGER commissioner_forget_on_leave;
CREATE TABLE commissioner_replies_kept AS SELECT * FROM commissioner_replies;
CREATE TABLE commissioner_effects_kept AS SELECT * FROM commissioner_effects;
CREATE TABLE commissioner_banners_kept AS SELECT * FROM commissioner_banners;
CREATE TABLE commissioner_dismissals_kept AS SELECT * FROM commissioner_banner_dismissals;
CREATE TABLE comment_mentions_kept AS SELECT * FROM comment_mentions;
DROP TABLE commissioner_banner_dismissals;
DROP TABLE commissioner_banners;
DROP TABLE commissioner_effects;
DROP TABLE commissioner_replies;
DROP TABLE comment_mentions;

CREATE TABLE comments_next (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  -- NULL for the Commissioner.
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  -- The comment this one answers. Only the Commissioner replies.
  reply_to TEXT REFERENCES comments_next(id) ON DELETE CASCADE,
  CHECK (reply_to IS NULL OR user_id IS NULL)
);
INSERT INTO comments_next (id,entry_id,user_id,body,created_at) SELECT id,entry_id,user_id,body,created_at FROM comments;
DROP TABLE comments;
ALTER TABLE comments_next RENAME TO comments;
CREATE INDEX comments_entry ON comments(entry_id, created_at);
CREATE INDEX comments_reply_to ON comments(reply_to);

-- Every published reply becomes the comment it always looked like.
INSERT INTO comments (id,entry_id,user_id,body,created_at,reply_to)
  SELECT r.id,c.entry_id,NULL,r.body,r.created_at,c.id FROM commissioner_replies_kept r
  JOIN comments c ON c.id=r.comment_id WHERE r.body IS NOT NULL;

CREATE TABLE comment_mentions (
  comment_id TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  start_offset INTEGER NOT NULL,
  end_offset INTEGER NOT NULL,
  PRIMARY KEY (comment_id, start_offset),
  FOREIGN KEY (group_id, user_id) REFERENCES memberships(group_id, user_id) ON DELETE CASCADE
);
INSERT INTO comment_mentions SELECT comment_id,group_id,user_id,start_offset,end_offset FROM comment_mentions_kept;
CREATE INDEX comment_mentions_member ON comment_mentions(group_id, user_id);

-- One run per tag. The tag is a comment, or the note of an entry, never both.
CREATE TABLE commissioner_replies (
  id TEXT PRIMARY KEY,
  comment_id TEXT UNIQUE REFERENCES comments(id) ON DELETE CASCADE,
  entry_id TEXT UNIQUE REFERENCES entries(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
  session TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'answered', 'limited', 'unavailable')),
  created_at INTEGER NOT NULL,
  group_note TEXT,
  goal_note TEXT,
  CHECK ((comment_id IS NULL) <> (entry_id IS NULL))
);
INSERT INTO commissioner_replies (id,comment_id,group_id,goal_id,session,status,created_at,group_note,goal_note)
  SELECT id,comment_id,group_id,goal_id,session,status,created_at,group_note,goal_note FROM commissioner_replies_kept;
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

DROP TABLE commissioner_replies_kept;
DROP TABLE commissioner_effects_kept;
DROP TABLE commissioner_banners_kept;
DROP TABLE commissioner_dismissals_kept;
DROP TABLE comment_mentions_kept;

CREATE TRIGGER commissioner_forget_on_leave AFTER DELETE ON memberships
BEGIN
  UPDATE commissioner_groups SET session = lower(hex(randomblob(16))) WHERE group_id = OLD.group_id;
  UPDATE commissioner_replies SET group_note = NULL, goal_note = NULL WHERE group_id = OLD.group_id;
END;

-- A run and its comment go together, whichever is deleted: the comment takes
-- the run's badge, pin, reaction and banner with it, and frees the tag's slot.
CREATE TRIGGER commissioner_run_follows_comment AFTER DELETE ON comments WHEN OLD.user_id IS NULL
BEGIN
  DELETE FROM commissioner_replies WHERE id = OLD.id;
END;
CREATE TRIGGER commissioner_comment_follows_run AFTER DELETE ON commissioner_replies
BEGIN
  DELETE FROM comments WHERE id = OLD.id AND user_id IS NULL;
END;

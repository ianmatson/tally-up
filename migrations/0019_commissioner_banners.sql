-- Only the newest banner survives. Replacing or deleting it cascades to its
-- dismissal receipts, so members never work through a backlog.
CREATE TABLE commissioner_banners (
  group_id TEXT PRIMARY KEY REFERENCES commissioner_groups(group_id) ON DELETE CASCADE,
  reply_id TEXT NOT NULL UNIQUE REFERENCES commissioner_replies(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 160)
);

CREATE TABLE commissioner_banner_dismissals (
  reply_id TEXT NOT NULL REFERENCES commissioner_banners(reply_id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (reply_id, user_id)
);
CREATE INDEX commissioner_banner_member ON commissioner_banner_dismissals(user_id);

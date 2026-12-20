-- An admin's rewrite of the character sheet. No row means the built-in default.
-- Separate from commissioner_groups so it survives turning the bot off and on.
CREATE TABLE commissioner_personalities (
  group_id TEXT PRIMARY KEY REFERENCES groups(id) ON DELETE CASCADE,
  body TEXT NOT NULL
);

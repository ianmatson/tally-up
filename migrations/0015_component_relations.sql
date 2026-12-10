-- What an admin said each activity is worth: "1 unit of this = ratio units of relative_to".
-- The weight column stays the derived share used for scoring. Null means no saved comparison (the first activity,
-- or goals from before this migration, which the form shows relative to the first activity).
ALTER TABLE components ADD COLUMN relative_to TEXT;
ALTER TABLE components ADD COLUMN ratio REAL;

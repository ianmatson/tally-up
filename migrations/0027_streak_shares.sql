-- A streak is now the days in a row a member ends on or ahead of an even share of the goal so far.
-- JSON of first day -> the share of the goal that line rises by each day from then on. Null when the goal has no streaks.
-- goals.streaks_from is still the first day that can count.
ALTER TABLE goals ADD COLUMN streak_shares TEXT;

UPDATE goals SET streak_shares = json_object(start_date,
  1.0 / (MAX(1, (SELECT COUNT(*) FROM memberships WHERE group_id = goals.group_id)) * (julianday(end_date) - julianday(start_date) + 1)))
WHERE streaks_from IS NOT NULL;

-- components.judged_from and streak_targets are no longer read or written. They stay until a later migration, because the
-- Worker that is live while this one runs still reads them.

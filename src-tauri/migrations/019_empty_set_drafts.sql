-- Earlier builds saved an empty row after the last input was erased.
-- A zero load, a partial entry, or a completion is still user data.
DELETE FROM set_logs WHERE is_completed = 0 AND weight IS NULL AND reps IS NULL;

-- New Athletic sessions always use two warmups, even on older forks. Only
-- index 5 proves a three-warmup workout: a shorter log from a three-warmup
-- fork can belong to either release. Leave it unresolved for the lifter.
ALTER TABLE workout_logs ADD COLUMN athletic_warmups INTEGER DEFAULT 2
  CHECK (athletic_warmups IN (2, 3));

WITH legacy AS (
  SELECT sl.workout_log_id, MAX(sl.set_index) AS last_set
  FROM set_logs sl
  JOIN workout_logs wl ON wl.id = sl.workout_log_id
  JOIN programs p ON p.id = wl.program_id
  JOIN wave_configs wc ON wc.exercise_id = sl.exercise_id
  JOIN wave_warmups wu ON wu.wave_config_id = wc.id AND wu.set_index = 2
  WHERE p.source_template_id = '531-athletic-v1'
  GROUP BY sl.workout_log_id
)
UPDATE workout_logs SET athletic_warmups = (
  SELECT CASE WHEN last_set >= 5 THEN 3 ELSE NULL END FROM legacy WHERE workout_log_id = workout_logs.id
) WHERE id IN (SELECT workout_log_id FROM legacy);

-- Opening a day creates a shell. Date the workout at its first completion,
-- not at preview time. Clearing or correcting sets must not redate history.
ALTER TABLE workout_logs ADD COLUMN has_started INTEGER NOT NULL DEFAULT 0 CHECK (has_started IN (0, 1));
UPDATE workout_logs SET has_started = 1
WHERE id IN (SELECT workout_log_id FROM set_logs WHERE is_completed = 1);

CREATE TRIGGER workout_first_completion AFTER INSERT ON set_logs
WHEN NEW.is_completed = 1
BEGIN
  UPDATE workout_logs SET started_at = NEW.logged_at, has_started = 1
  WHERE id = NEW.workout_log_id AND has_started = 0;
END;

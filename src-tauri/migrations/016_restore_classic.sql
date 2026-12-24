-- 005 applied the Wave percentages to Classic as well. Week -1 denotes warmups.
-- Keep both schedules here so a fork must match the entire damaged version
-- before we change even a single set. Base maxes and log identities are unrelated.
CREATE TEMPORARY TABLE _classic_sets (
  week_index INTEGER, set_index INTEGER, old_reps INTEGER, old_pct REAL,
  reps INTEGER, pct REAL, PRIMARY KEY (week_index, set_index)
);
INSERT INTO _classic_sets VALUES
  (-1, 0, 5, 0.40, 5, 0.40), (-1, 1, 3, 0.55, 5, 0.50), (-1, 2, 3, 0.60, 3, 0.60),
  ( 0, 0, 5, 0.70, 5, 0.65), ( 0, 1, 5, 0.75, 5, 0.75), ( 0, 2, 5, 0.80, 5, 0.85),
  ( 1, 0, 4, 0.75, 3, 0.70), ( 1, 1, 4, 0.80, 3, 0.80), ( 1, 2, 4, 0.85, 3, 0.90),
  ( 2, 0, 3, 0.80, 5, 0.75), ( 2, 1, 3, 0.85, 3, 0.85), ( 2, 2, 3, 0.90, 1, 0.95),
  ( 3, 0, 5, 0.40, 5, 0.40), ( 3, 1, 5, 0.50, 5, 0.50), ( 3, 2, 5, 0.60, 5, 0.60);

-- Templates are read-only seed data. Restore them even if a previous seed
-- was partial; only the rows that 005 could change need to be repaired.
CREATE TEMPORARY TABLE _classic_templates AS
SELECT c.id FROM wave_config_templates c
JOIN exercise_templates e ON e.id = c.exercise_template_id
WHERE e.template_id = '531-classic-v1';

UPDATE wave_warmup_templates AS s SET reps = r.reps, percentage = r.pct
FROM _classic_sets r
WHERE r.week_index = -1 AND r.set_index = s.set_index
  AND s.wave_config_id IN (SELECT id FROM _classic_templates);

UPDATE wave_week_set_templates AS s SET reps = r.reps, percentage = r.pct
FROM wave_week_templates w JOIN _classic_sets r ON r.week_index = w.week_index
WHERE w.id = s.wave_week_id AND r.set_index = s.set_index
  AND w.wave_config_id IN (SELECT id FROM _classic_templates);

-- Include untouched rows, labels, and backoff flags in the fingerprint.
-- Exact counts plus EXCEPT reject missing, extra and duplicate positions.
CREATE TEMPORARY VIEW _classic_actual AS
SELECT wave_config_id, -1 AS week_index, set_index, reps, percentage, 0 AS is_backoff
FROM wave_warmups
UNION ALL
SELECT w.wave_config_id, w.week_index, s.set_index, s.reps, s.percentage, s.is_backoff
FROM wave_weeks w JOIN wave_week_sets s ON s.wave_week_id = w.id;

CREATE TEMPORARY TABLE _classic_forks AS
SELECT c.id FROM wave_configs c
JOIN exercises e ON e.id = c.exercise_id
JOIN days d ON d.id = e.day_id
JOIN programs p ON p.id = d.program_id
WHERE p.source_template_id = '531-classic-v1' AND e.is_wave = 1
  AND e.exercise_key IN ('531_squat', '531_bench', '531_deadlift', '531_ohp')
  AND (SELECT COUNT(*) FROM wave_weeks WHERE wave_config_id = c.id) = 4
  AND NOT EXISTS (
    SELECT 1 FROM wave_weeks WHERE wave_config_id = c.id AND label IS NOT CASE week_index
      WHEN 0 THEN 'Wk1 (5s)' WHEN 1 THEN 'Wk2 (3s)'
      WHEN 2 THEN 'Wk3 (1s)' WHEN 3 THEN 'Wk4 (deload)' END
  )
  AND (SELECT COUNT(*) FROM _classic_actual WHERE wave_config_id = c.id) = 15
  AND NOT EXISTS (
    SELECT week_index, set_index, old_reps, old_pct, 0 FROM _classic_sets
    EXCEPT
    SELECT week_index, set_index, reps, percentage, is_backoff
    FROM _classic_actual WHERE wave_config_id = c.id
  );

UPDATE wave_warmups AS s SET reps = r.reps, percentage = r.pct
FROM _classic_sets r
WHERE r.week_index = -1 AND r.set_index = s.set_index
  AND s.wave_config_id IN (SELECT id FROM _classic_forks);

UPDATE wave_week_sets AS s SET reps = r.reps, percentage = r.pct
FROM wave_weeks w JOIN _classic_sets r ON r.week_index = w.week_index
WHERE w.id = s.wave_week_id AND r.set_index = s.set_index
  AND w.wave_config_id IN (SELECT id FROM _classic_forks);

DROP TABLE _classic_forks;
DROP VIEW _classic_actual;
DROP TABLE _classic_templates;
DROP TABLE _classic_sets;

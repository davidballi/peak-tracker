-- Repair gaps/collisions left by archive-inclusive migration indices and the
-- editor's former active-count append. Preserve visible order, breaking ties
-- by insertion order. Archived rows and all exercise identities stay intact.
-- Previously misplaced accessories cannot safely be identified from position
-- or default values: users may have moved/edited/logged them. Do not relocate,
-- recreate, merge, or replay 011/012 against those existing rows.
CREATE TEMPORARY TABLE _active_exercise_order AS
SELECT id, ROW_NUMBER() OVER (
  PARTITION BY day_id ORDER BY exercise_index, rowid
) - 1 AS new_index
FROM exercises WHERE archived_at IS NULL;

UPDATE exercises SET exercise_index = (
  SELECT new_index FROM _active_exercise_order WHERE id = exercises.id
)
WHERE id IN (SELECT id FROM _active_exercise_order);

DROP TABLE _active_exercise_order;

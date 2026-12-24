-- 006 left no provenance: never infer an offset from block numbers, undo a
-- possible import, move a workout, or rewrite an append-only training max.
-- If a program already advanced into a shifted block, its old cycle-zero log
-- can predate the automatic max that opened that block. Only separate the
-- current run with that evidence. Same-second or missing evidence is ambiguous.
UPDATE programs AS p
SET cycle = (SELECT MAX(cycle) + 1 FROM workout_logs WHERE program_id = p.id)
WHERE p.cycle = 0 AND p.block_num >= 6 AND EXISTS (
  SELECT 1 FROM workout_logs w
  JOIN days d ON d.program_id = w.program_id
  JOIN exercises e ON e.day_id = d.id
  JOIN training_maxes m ON m.exercise_id = e.id AND m.block_num = w.block_num
  WHERE w.program_id = p.id AND w.block_num = p.block_num AND w.cycle = p.cycle
    AND m.source = 'auto' AND julianday(m.created_at) > julianday(w.started_at)
);

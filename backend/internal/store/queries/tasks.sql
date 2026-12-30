-- name: ListTasks :many
SELECT * FROM tasks.tasks
WHERE tenant_id = @tenant_id AND area_id = ANY(@area_ids::bigint[])
  AND (@include_closed::boolean OR closed_at IS NULL OR closed_at >= (sqlc.narg('closed_since')::date)::timestamp AT TIME ZONE 'Europe/Berlin')
ORDER BY CASE WHEN sqlc.arg('by_position')::boolean THEN ARRAY[position] END, CASE WHEN sqlc.arg('by_position')::boolean THEN id END,
  due_date NULLS LAST, array_position(ARRAY['very_important', 'important', 'normal'], priority), created_at, id;

-- name: GetTask :one
SELECT * FROM tasks.tasks WHERE tenant_id = $1 AND id = $2;

-- name: LockTask :one
SELECT * FROM tasks.tasks WHERE tenant_id = $1 AND id = $2 FOR NO KEY UPDATE;

-- name: CreateTask :one
INSERT INTO tasks.tasks (id, tenant_id, area_id, office_id, title, description, responsible_id, deputy_id, due_date, priority, created_by, status)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
RETURNING *;

-- name: UpdateTask :exec
UPDATE tasks.tasks
SET area_id = $3, office_id = $4, title = $5, description = $6, responsible_id = $7, deputy_id = $8, due_date = $9, priority = $10,
    version = version + 1
WHERE tenant_id = $1 AND id = $2;

-- name: SetTaskStatus :exec
UPDATE tasks.tasks SET status = $3, waiting_for = $4, waiting_what = $5, closed_at = $6, version = version + 1
WHERE tenant_id = $1 AND id = $2;

-- name: TouchTask :exec
UPDATE tasks.tasks SET version = version + 1 WHERE tenant_id = $1 AND id = $2;

-- name: ListTaskSteps :many
SELECT * FROM tasks.steps WHERE tenant_id = @tenant_id AND task_id = ANY(@task_ids::uuid[]) ORDER BY task_id, position;

-- name: AddTaskStep :exec
INSERT INTO tasks.steps (id, tenant_id, task_id, title, office_id, responsible_id, due_date, position)
SELECT @id, @tenant_id, @task_id, @title, sqlc.narg('office_id'), sqlc.narg('responsible_id'), sqlc.narg('due_date'), COALESCE(max(s.position), 0) + 1
FROM tasks.steps s WHERE s.tenant_id = @tenant_id AND s.task_id = @task_id;

-- name: UpdateTaskStep :exec
UPDATE tasks.steps SET title = $3, done_at = $4, done_by = $5, office_id = $6, responsible_id = $7, due_date = $8 WHERE tenant_id = $1 AND id = $2;

-- name: OrderTaskSteps :exec
UPDATE tasks.steps SET position = array_position(@step_ids::uuid[], id)
WHERE tenant_id = @tenant_id AND task_id = @task_id;

-- name: DeleteTaskStep :exec
DELETE FROM tasks.steps WHERE tenant_id = $1 AND id = $2;

-- name: CountTaskComments :many
SELECT task_id, count(*) AS comments
FROM tasks.comments
WHERE tenant_id = @tenant_id AND task_id = ANY(@task_ids::uuid[])
GROUP BY task_id;

-- name: ListTaskComments :many
SELECT * FROM tasks.comments WHERE tenant_id = $1 AND task_id = $2 ORDER BY created_at, id;

-- name: AddTaskComment :exec
INSERT INTO tasks.comments (id, tenant_id, task_id, author_id, text) VALUES ($1, $2, $3, $4, $5);

-- name: ListTaskLabels :many
SELECT l.id, l.version, l.name, count(t.task_id) AS tasks
FROM tasks.labels l
LEFT JOIN tasks.task_labels t ON t.tenant_id = l.tenant_id AND t.label_id = l.id
WHERE l.tenant_id = @tenant_id AND (sqlc.narg('id')::uuid IS NULL OR l.id = sqlc.narg('id'))
GROUP BY l.id
ORDER BY lower(l.name), l.id;

-- name: CreateTaskLabel :exec
INSERT INTO tasks.labels (id, tenant_id, name) VALUES ($1, $2, $3);

-- name: RenameTaskLabel :exec
UPDATE tasks.labels SET name = $3, version = version + 1 WHERE tenant_id = $1 AND id = $2;

-- Whoever sets or removes labels locks them before any task, so that the two cannot deadlock.
-- name: LockTaskLabels :many
SELECT * FROM tasks.labels WHERE tenant_id = @tenant_id AND id = ANY(@ids::uuid[]) ORDER BY id FOR UPDATE;

-- name: ShareTaskLabels :many
SELECT id FROM tasks.labels WHERE tenant_id = @tenant_id AND id = ANY(@ids::uuid[]) ORDER BY id FOR KEY SHARE;

-- name: LockLabelledTasks :exec
SELECT t.id FROM tasks.tasks t
WHERE t.tenant_id = @tenant_id
  AND EXISTS (SELECT 1 FROM tasks.task_labels l WHERE l.tenant_id = t.tenant_id AND l.task_id = t.id AND l.label_id = @label_id)
ORDER BY t.id FOR NO KEY UPDATE;

-- Read after locking: waiting for a lock does not show that the label was taken off the task meanwhile.
-- name: ListLabelledTasks :many
SELECT task_id FROM tasks.task_labels WHERE tenant_id = @tenant_id AND label_id = @label_id;

-- name: TouchTasks :exec
UPDATE tasks.tasks SET version = version + 1 WHERE tenant_id = @tenant_id AND id = ANY(@ids::uuid[]);

-- name: CopyTaskLabel :exec
INSERT INTO tasks.task_labels (tenant_id, task_id, label_id)
SELECT l.tenant_id, l.task_id, @into_id::uuid FROM tasks.task_labels l WHERE l.tenant_id = @tenant_id AND l.label_id = @label_id
ON CONFLICT DO NOTHING;

-- name: RemoveTaskLabel :exec
DELETE FROM tasks.task_labels WHERE tenant_id = $1 AND label_id = $2;

-- name: DeleteTaskLabel :exec
DELETE FROM tasks.labels WHERE tenant_id = $1 AND id = $2;

-- name: ListLabelsOfTasks :many
SELECT t.task_id, l.id, l.name
FROM tasks.task_labels t
JOIN tasks.labels l ON l.tenant_id = t.tenant_id AND l.id = t.label_id
WHERE t.tenant_id = @tenant_id AND t.task_id = ANY(@task_ids::uuid[])
ORDER BY lower(l.name), l.id;

-- name: ClearLabelsOfTask :exec
DELETE FROM tasks.task_labels WHERE tenant_id = $1 AND task_id = $2;

-- name: AddLabelsToTask :exec
INSERT INTO tasks.task_labels (tenant_id, task_id, label_id) SELECT @tenant_id, @task_id, unnest(@label_ids::uuid[]);

-- Held until the end of the transaction, so that two cards cannot be placed into the same gap at once
-- and two changes of the columns cannot mix.
-- name: LockTaskOrder :exec
SELECT pg_advisory_xact_lock(hashtextextended(sqlc.arg('tenant_id')::text, 727102));

-- Puts the task between lo and hi of its column: on top without after_id, else below that card, or at the end
-- if it is not a readable card of the column. Nothing changes if the task already is there, unless it just moved in.
-- name: PlaceTask :execrows
UPDATE tasks.tasks t
SET position = CASE
    WHEN COALESCE(a.position, z.position) IS NULL THEN COALESCE(hi.position - 1, extract(epoch FROM clock_timestamp()))
    ELSE (COALESCE(a.position, z.position) + COALESCE(hi.position, extract(epoch FROM clock_timestamp()))) * 0.5
END
FROM tasks.tasks m
LEFT JOIN tasks.tasks a ON a.tenant_id = m.tenant_id AND a.id = sqlc.narg('after_id') AND a.status = sqlc.arg('status') AND a.id <> m.id
    AND a.area_id = ANY(sqlc.arg('area_ids')::bigint[])
LEFT JOIN LATERAL (
    SELECT e.id, e.position FROM tasks.tasks e
    WHERE e.tenant_id = m.tenant_id AND e.status = sqlc.arg('status') AND e.id <> m.id
      AND sqlc.narg('after_id')::uuid IS NOT NULL AND a.id IS NULL
    ORDER BY e.position DESC, e.id DESC LIMIT 1
) z ON true
LEFT JOIN LATERAL (
    SELECT n.id, n.position FROM tasks.tasks n
    WHERE n.tenant_id = m.tenant_id AND n.status = sqlc.arg('status') AND n.id <> m.id
      AND (sqlc.narg('after_id')::uuid IS NULL OR (n.position, n.id) > (a.position, a.id))
    ORDER BY n.position, n.id LIMIT 1
) hi ON true
WHERE t.tenant_id = sqlc.arg('tenant_id') AND t.id = sqlc.arg('id') AND m.tenant_id = t.tenant_id AND m.id = t.id
  AND (sqlc.arg('moved')::boolean OR NOT (
    COALESCE((t.position, t.id) > (COALESCE(a.position, z.position), COALESCE(a.id, z.id)), true)
    AND COALESCE((t.position, t.id) < (hi.position, hi.id), true)));

-- name: ListTaskColumns :many
SELECT status, name, position, version FROM tasks.columns WHERE tenant_id = $1;

-- name: SaveTaskColumnName :exec
INSERT INTO tasks.columns (tenant_id, status, name) VALUES ($1, $2, $3)
ON CONFLICT (tenant_id, status) DO UPDATE SET name = excluded.name, version = columns.version + 1;

-- name: SaveTaskColumnPosition :exec
INSERT INTO tasks.columns (tenant_id, status, position) VALUES ($1, $2, $3)
ON CONFLICT (tenant_id, status) DO UPDATE SET position = excluded.position, version = columns.version + 1;

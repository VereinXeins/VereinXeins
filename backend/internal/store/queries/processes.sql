-- name: ListProcessRuns :many
-- Everyone sees only runs they are responsible for or whose departments are involved.
SELECT * FROM processes.runs r
WHERE r.tenant_id = @tenant_id
  AND (sqlc.narg('run_id')::uuid IS NULL OR r.id = sqlc.narg('run_id')::uuid)
  AND (@include_closed::boolean OR r.closed_at IS NULL)
  AND (r.responsible_id = @user_id::bigint OR r.owner_department = ANY(@department_keys::text[])
       OR EXISTS (SELECT 1 FROM processes.steps s
                  WHERE s.tenant_id = r.tenant_id AND s.run_id = r.id AND s.department = ANY(@department_keys::text[])))
ORDER BY r.closed_at IS NOT NULL, r.event_date, r.created_at, r.id;

-- name: LockProcessRun :exec
SELECT 1 FROM processes.runs WHERE tenant_id = $1 AND id = $2 FOR NO KEY UPDATE;

-- name: CreateProcessRun :exec
INSERT INTO processes.runs (id, tenant_id, process_key, process_version, process_name, owner_department, title, event_date, responsible_id, input_fields, inputs, channels)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12);

-- name: UpdateProcessRun :exec
UPDATE processes.runs SET title = $3, event_date = $4, inputs = $5 WHERE tenant_id = $1 AND id = $2;

-- name: SetProcessRunResponsible :exec
UPDATE processes.runs SET responsible_id = $3 WHERE tenant_id = $1 AND id = $2;

-- name: ReleaseStepsOfResponsible :exec
UPDATE processes.steps SET claimed_by = NULL
WHERE tenant_id = $1 AND run_id = $2 AND state = 'open' AND department IS NULL;

-- name: CloseProcessRun :exec
UPDATE processes.runs SET state = $3, closed_at = now() WHERE tenant_id = $1 AND id = $2;

-- name: TouchProcessRun :exec
UPDATE processes.runs SET version = version + 1 WHERE tenant_id = $1 AND id = $2;

-- name: ListProcessSteps :many
SELECT * FROM processes.steps WHERE tenant_id = @tenant_id AND run_id = ANY(@run_ids::uuid[]) ORDER BY run_id, position;

-- name: AddProcessStep :exec
INSERT INTO processes.steps (id, tenant_id, run_id, position, key, title, instruction, condition, department, light, due_days, after_steps, checks_step, module, result_fields)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15);

-- name: SetProcessDueDates :exec
-- Closed steps keep the date that applied when they were closed.
UPDATE processes.steps s SET due_date = r.event_date + s.due_days
FROM processes.runs r
WHERE s.tenant_id = @tenant_id AND s.run_id = @run_id AND s.state = 'open'
  AND r.tenant_id = s.tenant_id AND r.id = s.run_id;

-- name: ClaimProcessStep :exec
UPDATE processes.steps SET claimed_by = $3 WHERE tenant_id = $1 AND id = $2;

-- name: SetProcessStepState :exec
UPDATE processes.steps SET state = $3, closed_by = $4, closed_at = $5, result = $6 WHERE tenant_id = $1 AND id = $2;

-- name: SkipOpenProcessSteps :exec
UPDATE processes.steps SET state = 'skipped', closed_by = @closed_by::bigint, closed_at = now()
WHERE tenant_id = @tenant_id AND run_id = @run_id AND state = 'open';

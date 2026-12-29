-- name: CreateDepartment :one
INSERT INTO departments (tenant_id, key, name, standard) VALUES ($1, $2, $3, $4) RETURNING *;

-- name: ListDepartments :many
SELECT * FROM departments WHERE tenant_id = $1 ORDER BY lower(name), key;

-- name: LockDepartment :one
SELECT * FROM departments WHERE tenant_id = $1 AND key = $2 FOR UPDATE;

-- name: UpdateDepartment :one
UPDATE departments SET name = $3, active = $4, version = version + 1 WHERE tenant_id = $1 AND key = $2 RETURNING *;

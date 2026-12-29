-- name: CreateDepartment :one
INSERT INTO departments (tenant_id, key, name, standard) VALUES ($1, $2, $3, $4) RETURNING *;

-- name: ListDepartments :many
SELECT * FROM departments WHERE tenant_id = $1 ORDER BY lower(name), key;

-- name: LockDepartment :one
SELECT * FROM departments WHERE tenant_id = $1 AND key = $2 FOR UPDATE;

-- name: UpdateDepartment :one
UPDATE departments SET name = $3, active = $4, version = version + 1 WHERE tenant_id = $1 AND key = $2 RETURNING *;

-- name: AddMissingStandardDepartment :exec
INSERT INTO departments (tenant_id, key, name, standard)
SELECT t.id, @key, @name, true FROM tenants t
ON CONFLICT DO NOTHING;

-- name: DropAssignmentsMissingInMemberships :exec
DELETE FROM membership_departments md
WHERE NOT EXISTS (SELECT 1 FROM memberships m
                  WHERE m.tenant_id = md.tenant_id AND m.user_id = md.user_id AND md.department_key = ANY (m.departments));

-- name: AddAssignmentsFromMemberships :exec
INSERT INTO membership_departments (tenant_id, user_id, department_key)
SELECT m.tenant_id, m.user_id, d FROM memberships m, unnest(m.departments) AS d
ON CONFLICT DO NOTHING;

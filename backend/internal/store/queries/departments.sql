-- name: CreateDepartment :one
INSERT INTO departments (tenant_id, key, name, standard) VALUES ($1, $2, $3, $4) RETURNING *;

-- name: ListDepartments :many
SELECT * FROM departments WHERE tenant_id = $1 ORDER BY lower(name), key;

-- name: GetDepartment :one
SELECT * FROM departments WHERE tenant_id = $1 AND key = $2;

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

-- name: AddDepartmentPermissions :exec
INSERT INTO department_permissions (tenant_id, department_key, permission)
SELECT @tenant_id, @department_key, unnest(@permissions::text[])
ON CONFLICT DO NOTHING;

-- name: MarkPermissionsSeeded :exec
UPDATE tenants SET permissions_seeded = true WHERE id = $1;

-- name: LockTenantsWithoutPermissions :many
SELECT id FROM tenants WHERE NOT permissions_seeded ORDER BY id FOR UPDATE;

-- name: ListAdminIDs :many
SELECT user_id FROM memberships WHERE tenant_id = $1 AND role = 'admin' ORDER BY user_id;

-- name: AssignDepartment :exec
INSERT INTO membership_departments (tenant_id, user_id, department_key) VALUES (@tenant_id, @user_id, @department_key)
ON CONFLICT DO NOTHING;

-- name: NameDepartmentForPreviousRelease :exec
UPDATE memberships SET departments = array_append(departments, @department_key::text), version = version + 1
WHERE tenant_id = @tenant_id AND user_id = @user_id AND NOT (@department_key::text = ANY (departments));

-- name: ListDepartmentPermissions :many
SELECT permission FROM department_permissions WHERE tenant_id = $1 AND department_key = $2 ORDER BY permission;

-- name: RemoveDepartmentPermissions :exec
DELETE FROM department_permissions
WHERE tenant_id = @tenant_id AND department_key = @department_key AND permission = ANY (@permissions::text[]);

-- name: TouchDepartment :one
UPDATE departments SET version = version + 1 WHERE tenant_id = $1 AND key = $2 RETURNING *;

-- name: ListDepartmentPeople :many
SELECT u.id, u.display_name
FROM membership_departments md
JOIN memberships m ON m.tenant_id = md.tenant_id AND m.user_id = md.user_id AND m.active
JOIN users u ON u.id = md.user_id
WHERE md.tenant_id = $1 AND md.department_key = $2
ORDER BY lower(u.display_name), u.id;

-- name: ListPermissionsOfDepartments :many
SELECT department_key, permission FROM department_permissions WHERE tenant_id = $1 ORDER BY department_key, permission;

-- name: SetTenant :exec
SELECT set_config('app.tenant_id', @tenant_id::text, true);

-- name: CreateTenant :one
INSERT INTO tenants (id, name, kind) VALUES ($1, $2, $3) RETURNING *;

-- name: CreatePrivateTenant :execrows
INSERT INTO tenants (id, name, kind, owner_id) VALUES (@id, 'Privat', 'private', @owner_id::bigint)
ON CONFLICT (owner_id) DO NOTHING;

-- name: GetPrivateTenantID :one
SELECT id FROM tenants WHERE owner_id = @owner_id::bigint;

-- name: ListTenants :many
SELECT sqlc.embed(t), (SELECT count(*) FROM memberships m WHERE m.tenant_id = t.id AND m.active) AS members
FROM tenants t
WHERE t.kind <> 'private'
ORDER BY lower(t.name), t.id;

-- name: GetTenant :one
SELECT sqlc.embed(t), (SELECT count(*) FROM memberships m WHERE m.tenant_id = t.id AND m.active) AS members
FROM tenants t
WHERE t.id = $1 AND t.kind <> 'private';

-- name: LockTenant :one
SELECT * FROM tenants WHERE id = $1 AND kind <> 'private' FOR NO KEY UPDATE;

-- name: UpdateTenant :exec
UPDATE tenants SET name = $2, kind = $3, active = $4, version = version + 1 WHERE id = $1;

-- name: ListAccessibleTenants :many
SELECT t.id, t.name, t.kind, t.owner_id, t.setup_version, t.setup_skipped_steps, t.setup_finished, m.admin,
       ARRAY(SELECT md.department_key FROM membership_departments md
             JOIN departments d ON d.tenant_id = md.tenant_id AND d.key = md.department_key
             WHERE md.tenant_id = m.tenant_id AND md.user_id = m.user_id AND d.active
             ORDER BY lower(d.name), d.key)::text[] AS departments,
       ARRAY(SELECT tm.app_function FROM tenant_app_functions tm WHERE tm.tenant_id = t.id AND tm.enabled ORDER BY tm.app_function)::text[] AS app_functions
FROM memberships m
JOIN tenants t ON t.id = m.tenant_id
WHERE m.user_id = $1 AND m.active AND t.active AND (t.owner_id IS NULL OR t.owner_id = m.user_id)
ORDER BY lower(t.name), t.id;

-- name: ListAccessiblePermissions :many
SELECT dp.tenant_id, dp.department_key, dp.permission
FROM memberships m
JOIN tenants t ON t.id = m.tenant_id
JOIN membership_departments md ON md.tenant_id = m.tenant_id AND md.user_id = m.user_id
JOIN departments d ON d.tenant_id = md.tenant_id AND d.key = md.department_key
JOIN department_permissions dp ON dp.tenant_id = d.tenant_id AND dp.department_key = d.key
WHERE m.user_id = $1 AND m.active AND t.active AND d.active
ORDER BY dp.tenant_id, dp.department_key, dp.permission;

-- name: CreateMembership :exec
INSERT INTO memberships (tenant_id, user_id, admin) VALUES (@tenant_id, @user_id, @admin);

-- name: LockMembership :one
SELECT active FROM memberships WHERE tenant_id = $1 AND user_id = $2 FOR NO KEY UPDATE;

-- name: UpdateMembership :exec
UPDATE memberships SET admin = @admin, active = @active, version = version + 1 WHERE tenant_id = @tenant_id AND user_id = @user_id;

-- name: TouchOtherMemberships :exec
UPDATE memberships SET version = version + 1 WHERE user_id = @user_id AND tenant_id <> @tenant_id;

-- name: TouchMemberships :exec
UPDATE memberships SET version = version + 1 WHERE user_id = $1;

-- name: CountActiveAdmins :one
SELECT count(*)
FROM memberships m
JOIN users u ON u.id = m.user_id
WHERE m.tenant_id = $1 AND m.admin AND m.active AND u.active;

-- name: ListMembers :many
SELECT sqlc.embed(u), m.admin AS member_admin, m.active AS member_active, m.version AS member_version,
       ARRAY(SELECT md.department_key FROM membership_departments md
             JOIN departments d ON d.tenant_id = md.tenant_id AND d.key = md.department_key
             WHERE md.tenant_id = m.tenant_id AND md.user_id = m.user_id
             ORDER BY lower(d.name), d.key)::text[] AS departments,
       EXISTS (SELECT 1 FROM memberships o JOIN tenants t ON t.id = o.tenant_id
               WHERE o.user_id = u.id AND o.tenant_id <> m.tenant_id AND t.kind <> 'private') AS in_other_tenants
FROM memberships m
JOIN users u ON u.id = m.user_id
WHERE m.tenant_id = $1
ORDER BY lower(u.display_name), u.id;

-- name: GetMember :one
SELECT sqlc.embed(u), m.admin AS member_admin, m.active AS member_active, m.version AS member_version,
       ARRAY(SELECT md.department_key FROM membership_departments md
             JOIN departments d ON d.tenant_id = md.tenant_id AND d.key = md.department_key
             WHERE md.tenant_id = m.tenant_id AND md.user_id = m.user_id
             ORDER BY lower(d.name), d.key)::text[] AS departments,
       EXISTS (SELECT 1 FROM memberships o JOIN tenants t ON t.id = o.tenant_id
               WHERE o.user_id = u.id AND o.tenant_id <> m.tenant_id AND t.kind <> 'private') AS in_other_tenants
FROM memberships m
JOIN users u ON u.id = m.user_id
WHERE m.tenant_id = $1 AND m.user_id = $2;

-- name: ListMemberNames :many
SELECT u.id, u.display_name, m.active,
       ARRAY(SELECT md.department_key FROM membership_departments md
             JOIN departments d ON d.tenant_id = md.tenant_id AND d.key = md.department_key
             WHERE md.tenant_id = m.tenant_id AND md.user_id = m.user_id AND d.active
             ORDER BY lower(d.name), d.key)::text[] AS departments,
       ARRAY(SELECT DISTINCT dp.permission FROM membership_departments md
             JOIN departments d ON d.tenant_id = md.tenant_id AND d.key = md.department_key
             JOIN department_permissions dp ON dp.tenant_id = d.tenant_id AND dp.department_key = d.key
             WHERE md.tenant_id = m.tenant_id AND md.user_id = m.user_id AND d.active
             ORDER BY dp.permission)::text[] AS permissions,
       ARRAY(SELECT ua.area_id FROM user_areas ua WHERE ua.tenant_id = m.tenant_id AND ua.user_id = m.user_id)::bigint[] AS area_ids
FROM memberships m
JOIN users u ON u.id = m.user_id
WHERE m.tenant_id = $1
ORDER BY lower(u.display_name), u.id;

-- name: ClearMembershipDepartments :exec
DELETE FROM membership_departments WHERE tenant_id = $1 AND user_id = $2;

-- name: AddMembershipDepartments :exec
INSERT INTO membership_departments (tenant_id, user_id, department_key)
SELECT @tenant_id, @user_id, unnest(@keys::text[]);

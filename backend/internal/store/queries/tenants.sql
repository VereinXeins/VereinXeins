-- name: SetTenant :exec
SELECT set_config('app.tenant_id', @tenant_id::text, true);

-- name: CreateTenant :one
INSERT INTO tenants (id, name, kind) VALUES ($1, $2, $3) RETURNING *;

-- name: ListAccessibleTenants :many
SELECT t.id, t.name, t.kind, m.role
FROM memberships m
JOIN tenants t ON t.id = m.tenant_id
WHERE m.user_id = $1 AND m.active AND t.active
ORDER BY lower(t.name), t.id;

-- name: CreateMembership :exec
INSERT INTO memberships (tenant_id, user_id, role) VALUES ($1, $2, $3);

-- name: LockMembership :one
SELECT * FROM memberships WHERE tenant_id = $1 AND user_id = $2 FOR NO KEY UPDATE;

-- name: UpdateMembership :exec
UPDATE memberships SET role = $3, active = $4 WHERE tenant_id = $1 AND user_id = $2;

-- name: CountActiveAdmins :one
SELECT count(*)
FROM memberships m
JOIN users u ON u.id = m.user_id
WHERE m.tenant_id = $1 AND m.role = 'admin' AND m.active AND u.active;

-- name: ListMembers :many
SELECT sqlc.embed(u), m.role AS member_role, m.active AS member_active,
       EXISTS (SELECT 1 FROM memberships o WHERE o.user_id = u.id AND o.tenant_id <> m.tenant_id) AS in_other_tenants
FROM memberships m
JOIN users u ON u.id = m.user_id
WHERE m.tenant_id = $1
ORDER BY lower(u.display_name), u.id;

-- name: GetMember :one
SELECT sqlc.embed(u), m.role AS member_role, m.active AS member_active,
       EXISTS (SELECT 1 FROM memberships o WHERE o.user_id = u.id AND o.tenant_id <> m.tenant_id) AS in_other_tenants
FROM memberships m
JOIN users u ON u.id = m.user_id
WHERE m.tenant_id = $1 AND m.user_id = $2;

-- name: SyncLegacyAccount :exec
UPDATE users u
SET role = $2,
    active = u.operator OR EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id AND m.active)
WHERE u.id = $1;

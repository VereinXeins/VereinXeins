-- name: ListAreas :many
SELECT * FROM areas WHERE tenant_id = $1 ORDER BY lower(name), id;

-- name: ListActiveAreas :many
SELECT * FROM areas WHERE tenant_id = $1 AND active ORDER BY lower(name), id;

-- name: ListActiveAreasForUser :many
SELECT a.*
FROM areas a
JOIN user_areas ua ON ua.area_id = a.id
WHERE a.tenant_id = $1 AND ua.user_id = $2 AND a.active
ORDER BY lower(a.name), a.id;

-- name: GetArea :one
SELECT * FROM areas WHERE tenant_id = $1 AND id = $2;

-- name: LockArea :one
SELECT * FROM areas WHERE tenant_id = $1 AND id = $2 FOR NO KEY UPDATE;

-- name: CountAreasByIDs :one
SELECT count(*) FROM areas WHERE tenant_id = $1 AND id = ANY(@ids::bigint[]);

-- name: CreateArea :one
INSERT INTO areas (tenant_id, name) VALUES ($1, $2) RETURNING *;

-- name: CreatePrivateArea :exec
-- The owner sees the id of the only area and clubs see the ids of theirs. Taken from the account,
-- it tells neither of them how many private spaces there are.
INSERT INTO areas (id, tenant_id, name) OVERRIDING SYSTEM VALUE VALUES (-sqlc.arg(owner_id)::bigint, @tenant_id, @name);

-- name: UpdateArea :one
UPDATE areas SET name = $3, active = $4, version = version + 1 WHERE tenant_id = $1 AND id = $2 RETURNING *;

-- name: ListOffices :many
SELECT o.id, o.version, o.area_id, o.name,
       o.holder_id, h.display_name AS holder_name,
       o.deputy_id, d.display_name AS deputy_name
FROM offices o
LEFT JOIN users h ON h.id = o.holder_id
LEFT JOIN users d ON d.id = o.deputy_id
WHERE o.tenant_id = $1 AND o.area_id = $2
ORDER BY lower(o.name), o.id;

-- name: ListTenantOffices :many
SELECT id, area_id, name, holder_id, deputy_id FROM offices WHERE tenant_id = $1 ORDER BY lower(name), id;

-- name: ListOfficesOfUser :many
SELECT o.id, o.name, a.name AS area_name, COALESCE(o.deputy_id = @user_id::bigint, false)::boolean AS deputy
FROM offices o
JOIN areas a ON a.id = o.area_id
WHERE o.tenant_id = @tenant_id AND a.active AND (o.holder_id = @user_id::bigint OR o.deputy_id = @user_id::bigint)
ORDER BY lower(a.name), lower(o.name), o.id;

-- name: GetOffice :one
SELECT o.id, o.version, o.area_id, o.name,
       o.holder_id, h.display_name AS holder_name,
       o.deputy_id, d.display_name AS deputy_name
FROM offices o
LEFT JOIN users h ON h.id = o.holder_id
LEFT JOIN users d ON d.id = o.deputy_id
WHERE o.tenant_id = $1 AND o.id = $2;

-- name: LockOffice :one
SELECT id FROM offices WHERE tenant_id = $1 AND id = $2 FOR UPDATE;

-- name: LockOfficesOfUser :many
SELECT id FROM offices
WHERE tenant_id = @tenant_id AND (holder_id = @user_id::bigint OR deputy_id = @user_id::bigint)
ORDER BY id
FOR UPDATE;

-- name: RemoveUserFromOffice :exec
UPDATE offices
SET holder_id = NULLIF(holder_id, @user_id::bigint),
    deputy_id = NULLIF(deputy_id, @user_id::bigint),
    version = version + 1
WHERE tenant_id = @tenant_id AND id = @id;

-- name: CreateOffice :one
INSERT INTO offices (tenant_id, area_id, name, holder_id, deputy_id)
VALUES ($1, $2, $3, $4, $5)
RETURNING id;

-- name: UpdateOffice :exec
UPDATE offices SET name = $3, holder_id = $4, deputy_id = $5, version = version + 1 WHERE tenant_id = $1 AND id = $2;

-- name: DeleteOffice :exec
DELETE FROM offices WHERE tenant_id = $1 AND id = $2;

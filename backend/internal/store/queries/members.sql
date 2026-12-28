-- name: ListClubMembers :many
SELECT * FROM members WHERE tenant_id = $1 ORDER BY lower(last_name), lower(first_name), id;

-- name: GetClubMember :one
SELECT * FROM members WHERE tenant_id = $1 AND id = $2;

-- name: LockClubMember :one
SELECT * FROM members WHERE tenant_id = $1 AND id = $2 FOR NO KEY UPDATE;

-- name: CreateClubMember :one
INSERT INTO members (id, tenant_id, first_name, last_name, email, phone, guardian_name, target_groups, email_allowed, preferred_channel)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
RETURNING *;

-- name: UpdateClubMember :one
UPDATE members
SET first_name = $3, last_name = $4, email = $5, phone = $6, guardian_name = $7, target_groups = $8, active = $9, email_allowed = $10, preferred_channel = $11,
    version = version + 1
WHERE tenant_id = $1 AND id = $2
RETURNING *;

-- name: ListActiveMembersInGroups :many
SELECT * FROM members WHERE tenant_id = @tenant_id AND active AND target_groups && @target_groups::text[] ORDER BY id;

-- name: ListClubMembersByID :many
SELECT * FROM members WHERE tenant_id = @tenant_id AND id = ANY(@ids::uuid[]) ORDER BY lower(last_name), lower(first_name), id;

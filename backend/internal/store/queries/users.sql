-- name: CountUsers :one
SELECT count(*) FROM users;

-- name: LockAccounts :exec
SELECT pg_advisory_xact_lock(727100);

-- name: CreateUser :one
INSERT INTO users (username, display_name, password_hash, role, must_change_password, operator)
VALUES ($1, $2, $3, $4, $5, $6)
RETURNING *;

-- name: GetUserByID :one
SELECT * FROM users WHERE id = $1;

-- name: LockUser :one
SELECT * FROM users WHERE id = $1 FOR NO KEY UPDATE;

-- name: GetUserByUsername :one
SELECT * FROM users WHERE username = $1;

-- name: SetUserDisplayName :exec
UPDATE users SET display_name = $2 WHERE id = $1;

-- name: SetUserPassword :exec
UPDATE users SET password_hash = $2, must_change_password = $3 WHERE id = $1;

-- name: TouchUserLogin :exec
UPDATE users SET last_login_at = now() WHERE id = $1;

-- name: ListUserAreaIDs :many
SELECT area_id FROM user_areas WHERE tenant_id = $1 AND user_id = $2 ORDER BY area_id;

-- name: ListAllUserAreas :many
SELECT user_id, area_id FROM user_areas WHERE tenant_id = $1 ORDER BY user_id, area_id;

-- name: DeleteUserAreas :exec
DELETE FROM user_areas WHERE tenant_id = $1 AND user_id = $2;

-- name: AddUserAreas :exec
INSERT INTO user_areas (tenant_id, user_id, area_id)
SELECT @tenant_id, @user_id::bigint, unnest(@area_ids::bigint[]);

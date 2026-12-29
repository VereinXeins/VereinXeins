-- name: CountUsers :one
SELECT count(*) FROM users;

-- name: LockAccounts :exec
SELECT pg_advisory_xact_lock(727100);

-- name: CreateUser :one
INSERT INTO users (username, display_name, password_hash, must_change_password, operator)
VALUES ($1, $2, $3, $4, $5)
RETURNING *;

-- name: GetUserByID :one
SELECT * FROM users WHERE id = $1;

-- name: LockUser :one
SELECT * FROM users WHERE id = $1 FOR NO KEY UPDATE;

-- name: GetUserByUsername :one
SELECT * FROM users WHERE username = $1;

-- name: SetUserDisplayName :exec
UPDATE users SET display_name = $2, version = version + 1 WHERE id = $1;

-- name: SetUserPassword :exec
UPDATE users SET password_hash = $2, must_change_password = $3, password_set_at = now() WHERE id = $1;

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

-- name: GetUserPicture :one
SELECT * FROM user_pictures WHERE user_id = $1;

-- name: GetUserPictureTime :one
SELECT updated_at FROM user_pictures WHERE user_id = $1;

-- name: SaveUserPicture :exec
INSERT INTO user_pictures (user_id, content_type, data)
VALUES ($1, $2, $3)
ON CONFLICT (user_id) DO UPDATE SET content_type = excluded.content_type, data = excluded.data, updated_at = now();

-- name: DeleteUserPicture :execrows
DELETE FROM user_pictures WHERE user_id = $1;

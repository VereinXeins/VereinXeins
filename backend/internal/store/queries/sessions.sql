-- name: CreateSession :exec
INSERT INTO sessions (token_hash, user_id, expires_at, user_agent, ip)
VALUES ($1, $2, $3, $4, $5);

-- name: GetSessionUser :one
SELECT sqlc.embed(u), s.last_seen_at
FROM sessions s
JOIN users u ON u.id = s.user_id
WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active;

-- name: TouchSession :exec
UPDATE sessions SET last_seen_at = now() WHERE token_hash = $1;

-- name: DeleteSession :exec
DELETE FROM sessions WHERE token_hash = $1;

-- name: DeleteUserSessions :exec
DELETE FROM sessions WHERE user_id = $1;

-- name: DeleteSessionsWithoutAccess :exec
DELETE FROM sessions s
WHERE s.user_id = $1
  AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = s.user_id AND u.operator)
  AND NOT EXISTS (SELECT 1 FROM memberships m JOIN tenants t ON t.id = m.tenant_id
                  WHERE m.user_id = s.user_id AND m.active AND t.kind <> 'private');

-- name: DeleteOtherUserSessions :exec
DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2;

-- name: DeleteExpiredSessions :exec
DELETE FROM sessions WHERE expires_at <= now();

-- name: LockLoginFailures :exec
SELECT pg_advisory_xact_lock(727101);

-- name: RecordLoginFailure :one
INSERT INTO login_failures (username, ip) VALUES ($1, $2) RETURNING id;

-- name: CountRecentLoginFailures :one
SELECT
    count(*) FILTER (WHERE username = @username)::bigint AS by_username,
    count(*) FILTER (WHERE username = @username AND ip = @ip)::bigint AS by_username_and_ip,
    count(*) FILTER (WHERE ip = @ip)::bigint AS by_ip
FROM login_failures
WHERE occurred_at > @since AND (username = @username OR ip = @ip);

-- name: ClearLoginFailures :exec
DELETE FROM login_failures WHERE username = $1 AND id <= @up_to_id;

-- name: DeleteLoginFailuresBefore :exec
DELETE FROM login_failures WHERE occurred_at < $1;

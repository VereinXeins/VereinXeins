-- name: GetMailbox :one
SELECT * FROM tenant_mailboxes WHERE tenant_id = $1;

-- name: SaveMailbox :one
INSERT INTO tenant_mailboxes AS m (tenant_id, kind, host, port, username, password, sender_address, sender_name, login_renewed_at, version)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
ON CONFLICT (tenant_id) DO UPDATE
SET kind = excluded.kind, host = excluded.host, port = excluded.port, username = excluded.username, password = excluded.password,
    sender_address = excluded.sender_address, sender_name = excluded.sender_name, login_renewed_at = excluded.login_renewed_at,
    tested_at = NULL, version = excluded.version
RETURNING *;

-- name: MarkMailboxTested :one
UPDATE tenant_mailboxes SET tested_at = now() WHERE tenant_id = $1 AND version = $2 RETURNING *;

-- name: RenewMailboxLogin :exec
UPDATE tenant_mailboxes SET password = $3, login_renewed_at = now() WHERE tenant_id = $1 AND version = $2 AND kind = 'microsoft';

-- name: LoseMailboxLogin :execrows
UPDATE tenant_mailboxes SET login_renewed_at = NULL, tested_at = NULL
WHERE tenant_id = $1 AND version = $2 AND login_renewed_at IS NOT NULL;

-- name: DeleteMailbox :execrows
DELETE FROM tenant_mailboxes WHERE tenant_id = $1;

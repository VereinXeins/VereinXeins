-- name: GetMailbox :one
SELECT * FROM tenant_mailboxes WHERE tenant_id = $1;

-- name: SaveMailbox :one
INSERT INTO tenant_mailboxes AS m (tenant_id, host, port, username, password, sender_address, sender_name, version)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
ON CONFLICT (tenant_id) DO UPDATE
SET host = excluded.host, port = excluded.port, username = excluded.username, password = excluded.password,
    sender_address = excluded.sender_address, sender_name = excluded.sender_name, tested_at = NULL, version = excluded.version
RETURNING *;

-- name: MarkMailboxTested :one
UPDATE tenant_mailboxes SET tested_at = now() WHERE tenant_id = $1 AND version = $2 RETURNING *;

-- name: DeleteMailbox :execrows
DELETE FROM tenant_mailboxes WHERE tenant_id = $1;

-- name: GetMailbox :one
SELECT * FROM tenant_mailboxes WHERE tenant_id = $1;

-- name: SaveMailbox :one
INSERT INTO tenant_mailboxes AS m (tenant_id, kind, host, port, username, password, sender_address, sender_name, login_renewed_at, version)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
ON CONFLICT (tenant_id) DO UPDATE
SET kind = excluded.kind, host = excluded.host, port = excluded.port, username = excluded.username, password = excluded.password,
    sender_address = excluded.sender_address, sender_name = excluded.sender_name, login_renewed_at = excluded.login_renewed_at,
    tested_at = NULL, login_refused = false, version = excluded.version
RETURNING *;

-- name: MarkMailboxTested :one
UPDATE tenant_mailboxes SET tested_at = now(), login_refused = false WHERE tenant_id = $1 AND version = $2 RETURNING *;

-- name: RenewMailboxLogin :exec
UPDATE tenant_mailboxes SET password = $3, login_renewed_at = now() WHERE tenant_id = $1 AND version = $2 AND kind = 'microsoft';

-- name: LoseMailboxLogin :execrows
UPDATE tenant_mailboxes SET login_renewed_at = NULL, tested_at = NULL
WHERE tenant_id = $1 AND version = $2 AND login_renewed_at IS NOT NULL;

-- name: RefuseMailboxLogin :execrows
UPDATE tenant_mailboxes SET login_refused = true, tested_at = NULL
WHERE tenant_id = $1 AND version = $2 AND tested_at IS NOT NULL;

-- name: DeleteMailbox :execrows
DELETE FROM tenant_mailboxes WHERE tenant_id = $1;

-- name: AddMail :exec
INSERT INTO mail_messages (id, tenant_id, occasion, subject_id, member_id) VALUES ($1, $2, $3, $4, $5)
ON CONFLICT (tenant_id, occasion, subject_id, member_id) DO NOTHING;

-- name: ListMails :many
SELECT * FROM mail_messages WHERE tenant_id = $1 AND subject_id = $2 ORDER BY id;

-- name: RepeatMails :execrows
UPDATE mail_messages SET status = 'waiting', reason = NULL, settled_at = NULL, waiting_since = now(), not_before = now()
WHERE tenant_id = $1 AND subject_id = $2 AND id = ANY (@ids::uuid[]) AND status IN ('failed', 'dropped');

-- name: TakeMail :one
UPDATE mail_messages SET not_before = now() + interval '5 minutes'
WHERE id = (
    SELECT w.id FROM mail_messages w
    WHERE w.tenant_id = $1 AND w.status = 'waiting' AND w.not_before <= now()
    ORDER BY w.not_before, w.id
    LIMIT 1
    FOR UPDATE SKIP LOCKED
)
RETURNING *;

-- name: ReleaseMail :exec
UPDATE mail_messages SET not_before = now() WHERE tenant_id = $1 AND id = $2 AND status = 'waiting';

-- name: SettleMail :execrows
UPDATE mail_messages SET status = $3, reason = $4, settled_at = now() WHERE tenant_id = $1 AND id = $2 AND status = 'waiting';

-- name: ExpireMails :execrows
UPDATE mail_messages SET status = 'failed', reason = @reason, settled_at = now()
WHERE tenant_id = @tenant_id AND status = 'waiting' AND waiting_since < @before::timestamptz;

-- name: CountWaitingMails :one
SELECT count(*) FROM mail_messages WHERE tenant_id = $1 AND status = 'waiting';

-- name: ResumeMails :execrows
UPDATE mail_messages SET waiting_since = now(), not_before = now() WHERE tenant_id = $1 AND status = 'waiting';

-- name: IsAccountAddress :one
SELECT EXISTS (
    SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id
    WHERE m.tenant_id = $1 AND m.active AND lower(u.username) = lower(@address::text)
);

DELETE FROM tenant_mailboxes WHERE kind = 'microsoft';
ALTER TABLE tenant_mailboxes
    DROP CONSTRAINT tenant_mailboxes_server,
    ALTER COLUMN host SET NOT NULL,
    ALTER COLUMN port SET NOT NULL,
    ALTER COLUMN username SET NOT NULL,
    DROP COLUMN login_renewed_at,
    DROP COLUMN kind;

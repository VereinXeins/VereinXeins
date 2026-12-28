-- A mailbox is reached either at a mail server with a password or through a login at Microsoft.
-- For Microsoft, password holds the refresh token.
ALTER TABLE tenant_mailboxes
    ADD COLUMN kind text NOT NULL DEFAULT 'smtp' CHECK (kind IN ('smtp', 'microsoft')),
    -- Empty for Microsoft once it no longer accepts the login.
    ADD COLUMN login_renewed_at timestamptz,
    ALTER COLUMN host DROP NOT NULL,
    ALTER COLUMN port DROP NOT NULL,
    ALTER COLUMN username DROP NOT NULL,
    ADD CONSTRAINT tenant_mailboxes_server CHECK (
        (kind = 'smtp' AND num_nonnulls(host, port, username) = 3 AND login_renewed_at IS NULL)
        OR (kind = 'microsoft' AND num_nonnulls(host, port, username) = 0)
    );

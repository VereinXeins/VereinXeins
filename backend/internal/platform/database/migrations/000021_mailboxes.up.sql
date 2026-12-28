-- The mailbox a club sends from. The password is encrypted with a key that is not in the database.
CREATE TABLE tenant_mailboxes (
    tenant_id      uuid PRIMARY KEY REFERENCES tenants (id),
    host           text NOT NULL,
    port           integer NOT NULL CHECK (port IN (465, 587)),
    username       text NOT NULL,
    password       bytea NOT NULL,
    sender_address text NOT NULL,
    sender_name    text NOT NULL,
    -- Empty as long as no test mail went out with exactly these settings.
    tested_at      timestamptz,
    version        bigint NOT NULL
);

ALTER TABLE tenant_mailboxes ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tenant_mailboxes USING (tenant_id = current_tenant());

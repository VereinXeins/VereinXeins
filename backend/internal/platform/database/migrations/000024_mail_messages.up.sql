-- One row for each mail to a member. Text and address are missing on purpose: both are read when the mail goes out.
CREATE TABLE mail_messages (
    id            uuid PRIMARY KEY,
    tenant_id     uuid NOT NULL REFERENCES tenants (id),
    -- What the mail is about, for example the invitation to a survey. The subject can belong to a module,
    -- so the core does not reference its table.
    occasion      text NOT NULL,
    subject_id    uuid NOT NULL,
    member_id     uuid NOT NULL,
    status        text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'sent', 'failed', 'dropped')),
    -- Why a mail failed or was dropped.
    reason        text CHECK ((reason IS NOT NULL) = (status IN ('failed', 'dropped'))),
    waiting_since timestamptz NOT NULL DEFAULT now(),
    -- Keeps two workers from taking the same mail. After a crash it is free again at this time.
    not_before    timestamptz NOT NULL DEFAULT now(),
    settled_at    timestamptz CHECK ((settled_at IS NULL) = (status = 'waiting')),
    UNIQUE (tenant_id, occasion, subject_id, member_id),
    FOREIGN KEY (tenant_id, member_id) REFERENCES members (tenant_id, id)
);
CREATE INDEX mail_messages_waiting_idx ON mail_messages (tenant_id, not_before) WHERE status = 'waiting';

ALTER TABLE mail_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON mail_messages USING (tenant_id = current_tenant());

-- Set when a mail server no longer accepts the password, so nothing is sent until an admin has looked at it.
ALTER TABLE tenant_mailboxes ADD COLUMN login_refused boolean NOT NULL DEFAULT false;

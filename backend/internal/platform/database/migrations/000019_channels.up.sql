-- A channel without a row is not used by the club.
CREATE TABLE tenant_channels (
    tenant_id  uuid NOT NULL REFERENCES tenants (id),
    channel    text NOT NULL CHECK (channel IN ('email', 'whatsapp', 'signal', 'website', 'notice_board', 'in_person')),
    used       boolean NOT NULL,
    note       text NOT NULL,
    version    bigint NOT NULL,
    PRIMARY KEY (tenant_id, channel)
);

ALTER TABLE tenant_channels ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tenant_channels USING (tenant_id = current_tenant());

ALTER TABLE tenants
    DROP CONSTRAINT tenants_setup_skipped_steps_check,
    ADD CONSTRAINT tenants_setup_skipped_steps_check
        CHECK (setup_skipped_steps <@ ARRAY['areas', 'people', 'members', 'channels']);

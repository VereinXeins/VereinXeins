CREATE TABLE members (
    id            uuid PRIMARY KEY,
    tenant_id     uuid NOT NULL REFERENCES tenants (id),
    first_name    text NOT NULL,
    last_name     text NOT NULL,
    email         text,
    phone         text,
    guardian_name text,
    target_groups text[] NOT NULL DEFAULT '{}'
        CHECK (target_groups <@ ARRAY['hobby_player', 'active_youth', 'active_adult', 'passive']),
    active        boolean NOT NULL DEFAULT true,
    version       bigint NOT NULL DEFAULT 1,
    created_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id)
);

ALTER TABLE members ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON members USING (tenant_id = current_tenant());

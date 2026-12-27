CREATE TABLE tenants (
    id          uuid PRIMARY KEY,
    name        text NOT NULL,
    kind        text NOT NULL CHECK (kind IN ('club', 'district')),
    active      boolean NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX tenants_name_key ON tenants (lower(name));

CREATE TABLE memberships (
    tenant_id   uuid NOT NULL REFERENCES tenants (id),
    user_id     bigint NOT NULL REFERENCES users (id),
    role        text NOT NULL CHECK (role IN ('admin', 'contributor')),
    active      boolean NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, user_id)
);
CREATE INDEX memberships_user_id_idx ON memberships (user_id);

ALTER TABLE users ADD COLUMN operator boolean NOT NULL DEFAULT false;

-- Everything that exists so far belongs to one organisation and becomes one tenant.
INSERT INTO tenants (id, name, kind)
SELECT '00000000-0000-7000-8000-000000000001', 'Bisheriger Bestand', 'club'
WHERE EXISTS (SELECT 1 FROM users);

INSERT INTO memberships (tenant_id, user_id, role, active)
SELECT '00000000-0000-7000-8000-000000000001', id, role, active FROM users;

UPDATE users SET operator = true
WHERE id = (SELECT min(id) FROM users WHERE role = 'admin' AND active);

-- The defaults only serve the previous release, which does not know tenants. The next migration drops them.
ALTER TABLE areas ADD COLUMN tenant_id uuid NOT NULL DEFAULT '00000000-0000-7000-8000-000000000001' REFERENCES tenants (id);
ALTER TABLE user_areas ADD COLUMN tenant_id uuid NOT NULL DEFAULT '00000000-0000-7000-8000-000000000001' REFERENCES tenants (id);
ALTER TABLE offices ADD COLUMN tenant_id uuid NOT NULL DEFAULT '00000000-0000-7000-8000-000000000001' REFERENCES tenants (id);
-- NULL marks platform events that belong to no tenant.
ALTER TABLE audit_log ADD COLUMN tenant_id uuid DEFAULT '00000000-0000-7000-8000-000000000001' REFERENCES tenants (id);
CREATE INDEX audit_log_tenant_idx ON audit_log (tenant_id, id);

DROP INDEX areas_name_key;
CREATE UNIQUE INDEX areas_name_key ON areas (tenant_id, lower(name));
-- Whether an organisation is a club or a district is now a property of the tenant.
ALTER TABLE areas ALTER COLUMN kind SET DEFAULT 'club';

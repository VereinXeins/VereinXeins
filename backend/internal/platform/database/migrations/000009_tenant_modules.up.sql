-- Platform data like memberships: it is read while signing in, before a tenant is chosen.
CREATE TABLE tenant_modules (
    tenant_id  uuid NOT NULL REFERENCES tenants (id),
    module     text NOT NULL,
    enabled    boolean NOT NULL,
    PRIMARY KEY (tenant_id, module)
);

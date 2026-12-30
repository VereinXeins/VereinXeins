-- A private space is a tenant with its owner as the only member.
ALTER TABLE tenants DROP CONSTRAINT tenants_kind_check;
ALTER TABLE tenants
    ADD CONSTRAINT tenants_kind_check CHECK (kind IN ('club', 'district', 'private')),
    ADD COLUMN owner_id bigint UNIQUE REFERENCES users (id),
    ADD CONSTRAINT tenants_owner_check CHECK ((kind = 'private') = (owner_id IS NOT NULL));

DROP INDEX tenants_name_key;
CREATE UNIQUE INDEX tenants_name_key ON tenants (lower(name)) WHERE kind <> 'private';

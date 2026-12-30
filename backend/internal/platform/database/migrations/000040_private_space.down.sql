-- Fails as long as there are private spaces: the release before would show them as clubs.
ALTER TABLE tenants DROP CONSTRAINT tenants_kind_check;
ALTER TABLE tenants ADD CONSTRAINT tenants_kind_check CHECK (kind IN ('club', 'district'));

DROP INDEX tenants_name_key;
CREATE UNIQUE INDEX tenants_name_key ON tenants (lower(name));

ALTER TABLE tenants DROP COLUMN owner_id;
DROP SEQUENCE private_audit_log_id_seq;

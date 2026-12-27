-- If the release before tenants had to be restarted meanwhile, it may have created or changed accounts
-- without touching memberships. Operators are skipped because their account stays active in any case.
INSERT INTO memberships (tenant_id, user_id, role, active)
SELECT t.id, u.id, u.role, u.active
FROM users u
JOIN tenants t ON t.id = '00000000-0000-7000-8000-000000000001'
WHERE NOT u.operator AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id);

UPDATE memberships m SET role = u.role, active = u.active
FROM users u
WHERE u.id = m.user_id AND NOT u.operator
  AND m.tenant_id = '00000000-0000-7000-8000-000000000001'
  AND (m.role <> u.role OR m.active <> u.active)
  AND NOT EXISTS (SELECT 1 FROM memberships o WHERE o.user_id = u.id AND o.tenant_id <> m.tenant_id);

-- From here on only the membership decides about access.
UPDATE users SET active = true WHERE NOT active;
ALTER TABLE users ALTER COLUMN role SET DEFAULT 'contributor';

ALTER TABLE areas ALTER COLUMN tenant_id DROP DEFAULT;
ALTER TABLE user_areas ALTER COLUMN tenant_id DROP DEFAULT;
ALTER TABLE offices ALTER COLUMN tenant_id DROP DEFAULT;
ALTER TABLE audit_log ALTER COLUMN tenant_id DROP DEFAULT;

-- References between tenant tables include the tenant, so they cannot point into another one.
ALTER TABLE areas ADD CONSTRAINT areas_tenant_id_id_key UNIQUE (tenant_id, id);

ALTER TABLE user_areas
    DROP CONSTRAINT user_areas_user_id_fkey,
    DROP CONSTRAINT user_areas_area_id_fkey,
    ADD CONSTRAINT user_areas_membership_fkey FOREIGN KEY (tenant_id, user_id) REFERENCES memberships (tenant_id, user_id),
    ADD CONSTRAINT user_areas_area_fkey FOREIGN KEY (tenant_id, area_id) REFERENCES areas (tenant_id, id);

ALTER TABLE offices
    DROP CONSTRAINT offices_area_id_fkey,
    DROP CONSTRAINT offices_holder_id_fkey,
    DROP CONSTRAINT offices_deputy_id_fkey,
    ADD CONSTRAINT offices_area_fkey FOREIGN KEY (tenant_id, area_id) REFERENCES areas (tenant_id, id),
    ADD CONSTRAINT offices_holder_fkey FOREIGN KEY (tenant_id, holder_id) REFERENCES memberships (tenant_id, user_id),
    ADD CONSTRAINT offices_deputy_fkey FOREIGN KEY (tenant_id, deputy_id) REFERENCES memberships (tenant_id, user_id);

ALTER TABLE audit_log
    DROP CONSTRAINT audit_log_area_id_fkey,
    ADD CONSTRAINT audit_log_area_fkey FOREIGN KEY (tenant_id, area_id) REFERENCES areas (tenant_id, id);

-- An unset or, on a reused connection, empty setting means: no tenant.
CREATE FUNCTION current_tenant() RETURNS uuid
    LANGUAGE sql STABLE AS
$$
    SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid
$$;

ALTER TABLE areas ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON areas USING (tenant_id = current_tenant());
ALTER TABLE user_areas ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON user_areas USING (tenant_id = current_tenant());
ALTER TABLE offices ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON offices USING (tenant_id = current_tenant());
-- Without a tenant only platform events can be read and written.
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON audit_log USING (tenant_id IS NOT DISTINCT FROM current_tenant());

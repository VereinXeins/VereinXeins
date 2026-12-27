DROP POLICY tenant_isolation ON audit_log;
ALTER TABLE audit_log DISABLE ROW LEVEL SECURITY;
DROP POLICY tenant_isolation ON offices;
ALTER TABLE offices DISABLE ROW LEVEL SECURITY;
DROP POLICY tenant_isolation ON user_areas;
ALTER TABLE user_areas DISABLE ROW LEVEL SECURITY;
DROP POLICY tenant_isolation ON areas;
ALTER TABLE areas DISABLE ROW LEVEL SECURITY;
DROP FUNCTION current_tenant();

ALTER TABLE audit_log
    DROP CONSTRAINT audit_log_area_fkey,
    ADD CONSTRAINT audit_log_area_id_fkey FOREIGN KEY (area_id) REFERENCES areas (id);
ALTER TABLE offices
    DROP CONSTRAINT offices_deputy_fkey,
    DROP CONSTRAINT offices_holder_fkey,
    DROP CONSTRAINT offices_area_fkey,
    ADD CONSTRAINT offices_area_id_fkey FOREIGN KEY (area_id) REFERENCES areas (id),
    ADD CONSTRAINT offices_holder_id_fkey FOREIGN KEY (holder_id) REFERENCES users (id),
    ADD CONSTRAINT offices_deputy_id_fkey FOREIGN KEY (deputy_id) REFERENCES users (id);
ALTER TABLE user_areas
    DROP CONSTRAINT user_areas_area_fkey,
    DROP CONSTRAINT user_areas_membership_fkey,
    ADD CONSTRAINT user_areas_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id),
    ADD CONSTRAINT user_areas_area_id_fkey FOREIGN KEY (area_id) REFERENCES areas (id);
ALTER TABLE areas DROP CONSTRAINT areas_tenant_id_id_key;

ALTER TABLE audit_log ALTER COLUMN tenant_id SET DEFAULT '00000000-0000-7000-8000-000000000001';
ALTER TABLE offices ALTER COLUMN tenant_id SET DEFAULT '00000000-0000-7000-8000-000000000001';
ALTER TABLE user_areas ALTER COLUMN tenant_id SET DEFAULT '00000000-0000-7000-8000-000000000001';
ALTER TABLE areas ALTER COLUMN tenant_id SET DEFAULT '00000000-0000-7000-8000-000000000001';
ALTER TABLE users ALTER COLUMN role DROP DEFAULT;

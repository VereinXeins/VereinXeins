-- Platform data like the name: it is read while signing in, before a tenant is chosen.
-- setup_version is separate from version, so that the setup does not make edits by operators outdated.
ALTER TABLE tenants
    ADD COLUMN setup_skipped_steps text[] NOT NULL DEFAULT '{}'
        CHECK (setup_skipped_steps <@ ARRAY['areas', 'people', 'members']),
    ADD COLUMN setup_finished boolean NOT NULL DEFAULT false,
    ADD COLUMN setup_version bigint NOT NULL DEFAULT 1;

-- Clubs that already work with the app must not be asked to set it up.
UPDATE tenants t SET setup_finished = true
WHERE EXISTS (SELECT 1 FROM areas a WHERE a.tenant_id = t.id)
   OR EXISTS (SELECT 1 FROM members m WHERE m.tenant_id = t.id)
   OR EXISTS (SELECT 1 FROM surveys.surveys s WHERE s.tenant_id = t.id)
   OR (SELECT count(*) FROM memberships m WHERE m.tenant_id = t.id) > 1;

ALTER TABLE tenants
    DROP CONSTRAINT tenants_setup_skipped_steps_check,
    ADD CONSTRAINT tenants_setup_skipped_steps_check
        CHECK (setup_skipped_steps <@ ARRAY['areas', 'people', 'members', 'channels', 'permissions']);

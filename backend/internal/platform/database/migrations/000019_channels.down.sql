UPDATE tenants SET setup_skipped_steps = array_remove(setup_skipped_steps, 'channels');
ALTER TABLE tenants
    DROP CONSTRAINT tenants_setup_skipped_steps_check,
    ADD CONSTRAINT tenants_setup_skipped_steps_check
        CHECK (setup_skipped_steps <@ ARRAY['areas', 'people', 'members']);

DROP TABLE tenant_channels;

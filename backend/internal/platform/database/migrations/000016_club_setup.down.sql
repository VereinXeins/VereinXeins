ALTER TABLE tenants
    DROP COLUMN setup_skipped_steps,
    DROP COLUMN setup_finished,
    DROP COLUMN setup_version;

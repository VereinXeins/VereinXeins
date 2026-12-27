-- name: UpdateTenantSetup :exec
UPDATE tenants SET setup_skipped_steps = $2, setup_finished = $3, setup_version = setup_version + 1 WHERE id = $1;

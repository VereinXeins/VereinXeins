-- name: EnableAppFunction :execrows
INSERT INTO tenant_app_functions AS tm (tenant_id, app_function, enabled) VALUES ($1, $2, true)
ON CONFLICT (tenant_id, app_function) DO UPDATE SET enabled = true WHERE NOT tm.enabled;

-- name: DisableAppFunction :execrows
UPDATE tenant_app_functions SET enabled = false WHERE tenant_id = $1 AND app_function = $2 AND enabled;

-- name: ShareAvailableAppFunction :one
SELECT tm.app_function FROM tenant_app_functions tm JOIN tenants t ON t.id = tm.tenant_id
WHERE tm.tenant_id = $1 AND tm.app_function = $2 AND tm.enabled AND t.active
FOR SHARE;

-- name: ListEnabledAppFunctions :many
SELECT app_function FROM tenant_app_functions WHERE tenant_id = $1 AND enabled;

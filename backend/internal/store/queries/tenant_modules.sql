-- name: EnableModule :execrows
INSERT INTO tenant_modules AS tm (tenant_id, module, enabled) VALUES ($1, $2, true)
ON CONFLICT (tenant_id, module) DO UPDATE SET enabled = true WHERE NOT tm.enabled;

-- name: DisableModule :execrows
UPDATE tenant_modules SET enabled = false WHERE tenant_id = $1 AND module = $2 AND enabled;

-- name: ShareAvailableModule :one
SELECT tm.module FROM tenant_modules tm JOIN tenants t ON t.id = tm.tenant_id
WHERE tm.tenant_id = $1 AND tm.module = $2 AND tm.enabled AND t.active
FOR SHARE;

-- name: ListEnabledModules :many
SELECT module FROM tenant_modules WHERE tenant_id = $1 AND enabled;

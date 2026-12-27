-- name: EnableModule :execrows
INSERT INTO tenant_modules AS tm (tenant_id, module, enabled) VALUES ($1, $2, true)
ON CONFLICT (tenant_id, module) DO UPDATE SET enabled = true WHERE NOT tm.enabled;

-- name: DisableModule :execrows
UPDATE tenant_modules SET enabled = false WHERE tenant_id = $1 AND module = $2 AND enabled;

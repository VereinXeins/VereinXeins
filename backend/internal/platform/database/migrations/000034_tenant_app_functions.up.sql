ALTER TABLE tenant_modules RENAME TO tenant_app_functions;
ALTER TABLE tenant_app_functions RENAME COLUMN module TO app_function;
ALTER TABLE tenant_app_functions RENAME CONSTRAINT tenant_modules_pkey TO tenant_app_functions_pkey;
ALTER TABLE tenant_app_functions RENAME CONSTRAINT tenant_modules_tenant_id_fkey TO tenant_app_functions_tenant_id_fkey;

-- The previous release still reads and writes the old name during a deployment.
CREATE VIEW tenant_modules AS SELECT tenant_id, app_function AS module, enabled FROM tenant_app_functions;

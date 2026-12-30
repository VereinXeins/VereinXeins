DROP VIEW tenant_modules;
ALTER TABLE tenant_app_functions RENAME CONSTRAINT tenant_app_functions_tenant_id_fkey TO tenant_modules_tenant_id_fkey;
ALTER TABLE tenant_app_functions RENAME CONSTRAINT tenant_app_functions_pkey TO tenant_modules_pkey;
ALTER TABLE tenant_app_functions RENAME COLUMN app_function TO module;
ALTER TABLE tenant_app_functions RENAME TO tenant_modules;

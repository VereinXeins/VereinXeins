CREATE VIEW tenant_modules AS SELECT tenant_id, app_function AS module, enabled FROM tenant_app_functions;

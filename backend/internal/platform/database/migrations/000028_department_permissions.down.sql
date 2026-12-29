-- The departments this migration added stay: they are own departments like any other.
ALTER TABLE tenants DROP COLUMN permissions_seeded;
DROP TABLE department_permissions;

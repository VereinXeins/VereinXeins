-- A platform table like departments: signing in reads the permissions of all tenants of an account before a tenant is set.
CREATE TABLE department_permissions (
    tenant_id       uuid NOT NULL,
    department_key  text NOT NULL,
    permission      text NOT NULL CHECK (length(permission) BETWEEN 1 AND 60),
    PRIMARY KEY (tenant_id, department_key, permission),
    FOREIGN KEY (tenant_id, department_key) REFERENCES departments (tenant_id, key) ON DELETE CASCADE
);

-- Tenants the previous release creates after this migration stay false and are equipped at the next start.
ALTER TABLE tenants ADD COLUMN permissions_seeded boolean NOT NULL DEFAULT false;

INSERT INTO department_permissions (tenant_id, department_key, permission)
SELECT t.id, s.department, s.permission
FROM tenants t
CROSS JOIN (VALUES
    ('board', 'members.read'), ('board', 'members.manage'), ('board', 'areas.manage'), ('board', 'channels.manage'),
    ('board', 'audit.read'), ('board', 'tasks.read'), ('board', 'tasks.create'), ('board', 'tasks.manage'), ('board', 'surveys.create'),
    ('finance', 'members.read'), ('finance', 'tasks.read'), ('finance', 'tasks.create'), ('finance', 'surveys.create'),
    ('sports', 'members.read'), ('sports', 'tasks.read'), ('sports', 'tasks.create'), ('sports', 'surveys.create'),
    ('youth', 'members.read'), ('youth', 'tasks.read'), ('youth', 'tasks.create'), ('youth', 'surveys.create'),
    ('events', 'members.read'), ('events', 'tasks.read'), ('events', 'tasks.create'), ('events', 'surveys.create'),
    ('work_duties', 'members.read'), ('work_duties', 'tasks.read'), ('work_duties', 'tasks.create'), ('work_duties', 'surveys.create'),
    ('public_relations', 'members.read'), ('public_relations', 'channels.manage'), ('public_relations', 'tasks.read'),
    ('public_relations', 'tasks.create'), ('public_relations', 'surveys.create'),
    ('membership', 'members.read'), ('membership', 'members.manage'), ('membership', 'tasks.read'), ('membership', 'tasks.create'),
    ('membership', 'surveys.create'),
    ('facilities', 'members.read'), ('facilities', 'tasks.read'), ('facilities', 'tasks.create'), ('facilities', 'surveys.create'),
    ('sponsoring', 'members.read'), ('sponsoring', 'tasks.read'), ('sponsoring', 'tasks.create'), ('sponsoring', 'surveys.create')
) AS s (department, permission);

-- Own departments keep what they did so far, plus tasks, which hung on the role.
INSERT INTO department_permissions (tenant_id, department_key, permission)
SELECT d.tenant_id, d.key, p
FROM departments d
CROSS JOIN unnest(ARRAY['members.read', 'tasks.read', 'tasks.create', 'surveys.create']) AS p
WHERE NOT d.standard;

-- Admins keep members, areas, tasks and the audit log through a department of their own.
WITH created AS (
    INSERT INTO departments (tenant_id, key, name)
    SELECT t.id, gen_random_uuid()::text,
           CASE WHEN EXISTS (SELECT 1 FROM departments d WHERE d.tenant_id = t.id AND lower(d.name) = 'verwaltung')
                THEN 'Verwaltung 2' ELSE 'Verwaltung' END
    FROM tenants t
    RETURNING tenant_id, key
), permitted AS (
    INSERT INTO department_permissions (tenant_id, department_key, permission)
    SELECT c.tenant_id, c.key, p
    FROM created c
    CROSS JOIN unnest(ARRAY['members.read', 'members.manage', 'areas.manage', 'channels.manage', 'mailbox.manage',
                            'audit.read', 'tasks.read', 'tasks.manage']) AS p
), assigned AS (
    INSERT INTO membership_departments (tenant_id, user_id, department_key)
    SELECT m.tenant_id, m.user_id, c.key
    FROM memberships m JOIN created c ON c.tenant_id = m.tenant_id
    WHERE m.role = 'admin'
)
UPDATE memberships m SET departments = array_append(m.departments, c.key), version = m.version + 1
FROM created c
WHERE c.tenant_id = m.tenant_id AND m.role = 'admin';

-- Whoever had no department that counts would lose tasks.
WITH lacking AS (
    SELECT m.tenant_id, m.user_id
    FROM memberships m
    WHERE m.role <> 'admin'
      AND NOT EXISTS (SELECT 1 FROM membership_departments md
                      JOIN departments d ON d.tenant_id = md.tenant_id AND d.key = md.department_key
                      WHERE md.tenant_id = m.tenant_id AND md.user_id = m.user_id AND d.active)
), created AS (
    INSERT INTO departments (tenant_id, key, name)
    SELECT t.tenant_id, gen_random_uuid()::text,
           CASE WHEN EXISTS (SELECT 1 FROM departments d WHERE d.tenant_id = t.tenant_id AND lower(d.name) = 'mitarbeit')
                THEN 'Mitarbeit 2' ELSE 'Mitarbeit' END
    FROM (SELECT DISTINCT tenant_id FROM lacking) t
    RETURNING tenant_id, key
), permitted AS (
    INSERT INTO department_permissions (tenant_id, department_key, permission)
    SELECT c.tenant_id, c.key, p
    FROM created c
    CROSS JOIN unnest(ARRAY['tasks.read', 'tasks.create']) AS p
), assigned AS (
    INSERT INTO membership_departments (tenant_id, user_id, department_key)
    SELECT l.tenant_id, l.user_id, c.key
    FROM lacking l JOIN created c ON c.tenant_id = l.tenant_id
)
UPDATE memberships m SET departments = array_append(m.departments, c.key), version = m.version + 1
FROM lacking l JOIN created c ON c.tenant_id = l.tenant_id
WHERE m.tenant_id = l.tenant_id AND m.user_id = l.user_id;

UPDATE tenants SET permissions_seeded = true;

ALTER TABLE memberships
    ADD COLUMN role text NOT NULL DEFAULT 'contributor' CHECK (role IN ('admin', 'contributor')),
    ADD COLUMN departments text[] NOT NULL DEFAULT '{}';
UPDATE memberships SET role = 'admin' WHERE admin;
UPDATE memberships m SET departments = d.keys
FROM (SELECT tenant_id, user_id, array_agg(department_key ORDER BY department_key) AS keys
      FROM membership_departments GROUP BY tenant_id, user_id) d
WHERE d.tenant_id = m.tenant_id AND d.user_id = m.user_id;

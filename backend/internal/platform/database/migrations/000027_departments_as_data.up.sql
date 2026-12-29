-- Platform tables like memberships: signing in reads the departments of all tenants of an account before a tenant is set.
CREATE TABLE departments (
    tenant_id   uuid NOT NULL REFERENCES tenants (id),
    key         text NOT NULL,
    name        text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
    standard    boolean NOT NULL DEFAULT false,
    active      boolean NOT NULL DEFAULT true,
    version     bigint NOT NULL DEFAULT 1,
    created_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, key)
);
CREATE UNIQUE INDEX departments_name_key ON departments (tenant_id, lower(name));

CREATE TABLE membership_departments (
    tenant_id       uuid NOT NULL,
    user_id         bigint NOT NULL,
    department_key  text NOT NULL,
    PRIMARY KEY (tenant_id, user_id, department_key),
    FOREIGN KEY (tenant_id, user_id) REFERENCES memberships (tenant_id, user_id),
    FOREIGN KEY (tenant_id, department_key) REFERENCES departments (tenant_id, key)
);

INSERT INTO departments (tenant_id, key, name, standard)
SELECT t.id, d.key, d.name, true
FROM tenants t
CROSS JOIN (VALUES
    ('board', 'Vorstand'), ('finance', 'Finanzen'), ('sports', 'Sport'), ('youth', 'Jugend'),
    ('events', 'Veranstaltungen'), ('work_duties', 'Arbeitseinsätze'), ('public_relations', 'Öffentlichkeitsarbeit'),
    ('membership', 'Mitgliederverwaltung'), ('facilities', 'Infrastruktur & Material'), ('sponsoring', 'Sponsoring')
) AS d (key, name);

INSERT INTO membership_departments (tenant_id, user_id, department_key)
SELECT DISTINCT m.tenant_id, m.user_id, d FROM memberships m, unnest(m.departments) AS d;

-- The column is still written for the previous release and now also takes keys of own departments.
ALTER TABLE memberships DROP CONSTRAINT memberships_departments_check;

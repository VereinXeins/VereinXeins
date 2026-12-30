-- The default also places tasks that the previous release creates at the end of their column.
ALTER TABLE tasks.tasks ADD COLUMN position numeric NOT NULL DEFAULT extract(epoch FROM clock_timestamp());

-- Numbered per tenant, not per column: the previous release changes the status and keeps the number.
UPDATE tasks.tasks t SET position = n.position
FROM (
    SELECT id, row_number() OVER (
        PARTITION BY tenant_id
        ORDER BY due_date NULLS LAST, array_position(ARRAY['very_important', 'important', 'normal'], priority), created_at, id
    ) AS position
    FROM tasks.tasks
) n
WHERE t.id = n.id;

CREATE INDEX tasks_position_idx ON tasks.tasks (tenant_id, status, position);

-- A row exists once a column was changed. Without name or position the standard one applies.
CREATE TABLE tasks.columns (
    tenant_id  uuid NOT NULL REFERENCES tenants (id),
    status     text NOT NULL CHECK (status IN ('idea', 'open', 'in_progress', 'waiting', 'done')),
    name       text CHECK (length(name) BETWEEN 1 AND 40),
    position   integer,
    version    bigint NOT NULL DEFAULT 1,
    PRIMARY KEY (tenant_id, status)
);

ALTER TABLE tasks.columns ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tasks.columns USING (tenant_id = current_tenant());

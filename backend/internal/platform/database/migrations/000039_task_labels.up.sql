CREATE TABLE tasks.labels (
    id          uuid PRIMARY KEY,
    tenant_id   uuid NOT NULL REFERENCES tenants (id),
    name        text NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
    version     bigint NOT NULL DEFAULT 1,
    created_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id)
);
CREATE UNIQUE INDEX labels_name_key ON tasks.labels (tenant_id, lower(name));

CREATE TABLE tasks.task_labels (
    tenant_id  uuid NOT NULL,
    task_id    uuid NOT NULL,
    label_id   uuid NOT NULL,
    PRIMARY KEY (task_id, label_id),
    FOREIGN KEY (tenant_id, task_id) REFERENCES tasks.tasks (tenant_id, id),
    FOREIGN KEY (tenant_id, label_id) REFERENCES tasks.labels (tenant_id, id)
);
CREATE INDEX task_labels_label_idx ON tasks.task_labels (tenant_id, label_id);

ALTER TABLE tasks.labels ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tasks.labels USING (tenant_id = current_tenant());
ALTER TABLE tasks.task_labels ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tasks.task_labels USING (tenant_id = current_tenant());

INSERT INTO department_permissions (tenant_id, department_key, permission)
SELECT tenant_id, key, 'tasks.labels' FROM departments WHERE standard AND key = 'board';
UPDATE departments SET version = version + 1 WHERE standard AND key = 'board';

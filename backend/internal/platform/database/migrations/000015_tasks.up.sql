CREATE SCHEMA tasks;

ALTER TABLE offices ADD CONSTRAINT offices_tenant_id_id_key UNIQUE (tenant_id, id);

CREATE TABLE tasks.tasks (
    id              uuid PRIMARY KEY,
    tenant_id       uuid NOT NULL REFERENCES tenants (id),
    area_id         bigint NOT NULL,
    office_id       bigint,
    title           text NOT NULL,
    description     text NOT NULL,
    responsible_id  bigint,
    deputy_id       bigint,
    due_date        date,
    priority        text NOT NULL CHECK (priority IN ('normal', 'important', 'very_important')),
    status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'waiting', 'done', 'discarded')),
    waiting_for     text,
    waiting_what    text,
    created_by      bigint NOT NULL,
    closed_at       timestamptz,
    version         bigint NOT NULL DEFAULT 1,
    created_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    CHECK (responsible_id <> deputy_id),
    CHECK ((status = 'waiting') = (waiting_for IS NOT NULL)),
    CHECK (waiting_what IS NULL OR waiting_for IS NOT NULL),
    CHECK ((status IN ('done', 'discarded')) = (closed_at IS NOT NULL)),
    FOREIGN KEY (tenant_id, area_id) REFERENCES areas (tenant_id, id),
    FOREIGN KEY (tenant_id, office_id) REFERENCES offices (tenant_id, id),
    FOREIGN KEY (tenant_id, responsible_id) REFERENCES memberships (tenant_id, user_id),
    FOREIGN KEY (tenant_id, deputy_id) REFERENCES memberships (tenant_id, user_id),
    FOREIGN KEY (tenant_id, created_by) REFERENCES memberships (tenant_id, user_id)
);
CREATE INDEX tasks_area_idx ON tasks.tasks (tenant_id, area_id);
CREATE INDEX tasks_office_idx ON tasks.tasks (tenant_id, office_id);

-- The position is checked at the end of a statement, so that one update can swap steps.
CREATE TABLE tasks.steps (
    id         uuid PRIMARY KEY,
    tenant_id  uuid NOT NULL,
    task_id    uuid NOT NULL,
    position   integer NOT NULL,
    title      text NOT NULL,
    done_at    timestamptz,
    done_by    bigint,
    UNIQUE (task_id, position) DEFERRABLE INITIALLY IMMEDIATE,
    CHECK ((done_at IS NULL) = (done_by IS NULL)),
    FOREIGN KEY (tenant_id, task_id) REFERENCES tasks.tasks (tenant_id, id),
    FOREIGN KEY (tenant_id, done_by) REFERENCES memberships (tenant_id, user_id)
);

CREATE TABLE tasks.comments (
    id          uuid PRIMARY KEY,
    tenant_id   uuid NOT NULL,
    task_id     uuid NOT NULL,
    author_id   bigint NOT NULL,
    text        text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (tenant_id, task_id) REFERENCES tasks.tasks (tenant_id, id),
    FOREIGN KEY (tenant_id, author_id) REFERENCES memberships (tenant_id, user_id)
);
CREATE INDEX comments_task_idx ON tasks.comments (task_id);

ALTER TABLE tasks.tasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tasks.tasks USING (tenant_id = current_tenant());
ALTER TABLE tasks.steps ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tasks.steps USING (tenant_id = current_tenant());
ALTER TABLE tasks.comments ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tasks.comments USING (tenant_id = current_tenant());

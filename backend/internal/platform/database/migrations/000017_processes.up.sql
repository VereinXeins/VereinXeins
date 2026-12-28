CREATE SCHEMA processes;

CREATE TABLE processes.runs (
    id                uuid PRIMARY KEY,
    tenant_id         uuid NOT NULL REFERENCES tenants (id),
    process_key       text NOT NULL,
    process_version   integer NOT NULL,
    process_name      text NOT NULL,
    owner_department  text NOT NULL,
    title             text NOT NULL,
    event_date        date NOT NULL,
    responsible_id    bigint NOT NULL,
    state             text NOT NULL DEFAULT 'running' CHECK (state IN ('running', 'completed', 'cancelled')),
    closed_at         timestamptz,
    version           bigint NOT NULL DEFAULT 1,
    created_at        timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    CHECK ((state = 'running') = (closed_at IS NULL)),
    FOREIGN KEY (tenant_id, responsible_id) REFERENCES memberships (tenant_id, user_id)
);

-- Copied from the description in code when a run starts. No department means the responsible person.
CREATE TABLE processes.steps (
    id           uuid PRIMARY KEY,
    tenant_id    uuid NOT NULL,
    run_id       uuid NOT NULL,
    position     integer NOT NULL,
    key          text NOT NULL,
    title        text NOT NULL,
    instruction  text NOT NULL,
    condition    text,
    department   text,
    light        text NOT NULL CHECK (light IN ('red', 'yellow', 'green')),
    due_date     date,
    after_steps  text[] NOT NULL,
    checks_step  text,
    state        text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'done', 'skipped')),
    claimed_by   bigint,
    closed_by    bigint,
    closed_at    timestamptz,
    UNIQUE (run_id, key),
    UNIQUE (run_id, position),
    CHECK ((state = 'open') = (closed_at IS NULL)),
    CHECK ((state = 'open') = (closed_by IS NULL)),
    FOREIGN KEY (tenant_id, run_id) REFERENCES processes.runs (tenant_id, id),
    FOREIGN KEY (tenant_id, claimed_by) REFERENCES memberships (tenant_id, user_id),
    FOREIGN KEY (tenant_id, closed_by) REFERENCES memberships (tenant_id, user_id)
);

ALTER TABLE processes.runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON processes.runs USING (tenant_id = current_tenant());
ALTER TABLE processes.steps ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON processes.steps USING (tenant_id = current_tenant());

CREATE SCHEMA surveys;

CREATE TABLE surveys.surveys (
    id              uuid PRIMARY KEY,
    tenant_id       uuid NOT NULL REFERENCES tenants (id),
    responsible_id  bigint NOT NULL,
    department      text NOT NULL,
    name            text NOT NULL,
    description     text NOT NULL,
    multiple_choice boolean NOT NULL,
    mandatory       boolean NOT NULL,
    target_groups   text[] NOT NULL,
    started_at      timestamptz,
    deadline        date,
    version         bigint NOT NULL DEFAULT 1,
    created_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    CHECK ((started_at IS NULL) = (deadline IS NULL)),
    FOREIGN KEY (tenant_id, responsible_id) REFERENCES memberships (tenant_id, user_id)
);
CREATE UNIQUE INDEX surveys_name_key ON surveys.surveys (tenant_id, lower(name));

CREATE TABLE surveys.options (
    id         uuid PRIMARY KEY,
    tenant_id  uuid NOT NULL,
    survey_id  uuid NOT NULL,
    position   integer NOT NULL,
    label      text NOT NULL,
    UNIQUE (tenant_id, survey_id, id),
    UNIQUE (survey_id, position),
    FOREIGN KEY (tenant_id, survey_id) REFERENCES surveys.surveys (tenant_id, id)
);

CREATE TABLE surveys.viewers (
    tenant_id  uuid NOT NULL,
    survey_id  uuid NOT NULL,
    user_id    bigint NOT NULL,
    PRIMARY KEY (survey_id, user_id),
    FOREIGN KEY (tenant_id, survey_id) REFERENCES surveys.surveys (tenant_id, id),
    FOREIGN KEY (tenant_id, user_id) REFERENCES memberships (tenant_id, user_id)
);

-- target_groups keeps what applied at the start, because members may change groups later.
CREATE TABLE surveys.participants (
    id             uuid PRIMARY KEY,
    tenant_id      uuid NOT NULL,
    survey_id      uuid NOT NULL,
    member_id      uuid NOT NULL,
    target_groups  text[] NOT NULL,
    token          bytea NOT NULL UNIQUE,
    responded_at   timestamptz,
    UNIQUE (tenant_id, survey_id, id),
    UNIQUE (survey_id, member_id),
    FOREIGN KEY (tenant_id, survey_id) REFERENCES surveys.surveys (tenant_id, id),
    FOREIGN KEY (tenant_id, member_id) REFERENCES members (tenant_id, id)
);

ALTER TABLE surveys.surveys ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON surveys.surveys USING (tenant_id = current_tenant());
ALTER TABLE surveys.options ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON surveys.options USING (tenant_id = current_tenant());
ALTER TABLE surveys.viewers ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON surveys.viewers USING (tenant_id = current_tenant());
ALTER TABLE surveys.participants ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON surveys.participants USING (tenant_id = current_tenant());

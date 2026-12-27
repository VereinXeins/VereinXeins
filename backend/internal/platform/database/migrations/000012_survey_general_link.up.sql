-- One general link per survey replaces the personal ones. The previous release still runs while this is applied,
-- so participants.token, participants.responded_at and response_options are only unused from now on.
ALTER TABLE surveys.surveys
    ADD COLUMN anonymous boolean NOT NULL DEFAULT false,
    ADD COLUMN token bytea UNIQUE,
    ADD CHECK (NOT (mandatory AND anonymous));
ALTER TABLE surveys.participants ALTER COLUMN token DROP NOT NULL;

UPDATE surveys.surveys SET token = uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()) WHERE started_at IS NOT NULL;

-- name and email are what the person typed in; participant_id is the member this was matched to.
-- assigned_by_hand also marks a removed assignment, so that nothing is matched automatically again.
CREATE TABLE surveys.answers (
    id              uuid PRIMARY KEY,
    tenant_id       uuid NOT NULL,
    survey_id       uuid NOT NULL,
    participant_id  uuid,
    assigned_by_hand boolean NOT NULL DEFAULT false,
    name            text,
    email           text,
    received_at     timestamptz NOT NULL,
    UNIQUE (tenant_id, survey_id, id),
    CHECK ((name IS NULL) = (email IS NULL)),
    CHECK (name IS NOT NULL OR participant_id IS NULL),
    FOREIGN KEY (tenant_id, survey_id) REFERENCES surveys.surveys (tenant_id, id),
    FOREIGN KEY (tenant_id, survey_id, participant_id) REFERENCES surveys.participants (tenant_id, survey_id, id)
);
CREATE INDEX answers_survey_idx ON surveys.answers (survey_id);

CREATE TABLE surveys.answer_options (
    tenant_id  uuid NOT NULL,
    survey_id  uuid NOT NULL,
    answer_id  uuid NOT NULL,
    option_id  uuid NOT NULL,
    PRIMARY KEY (answer_id, option_id),
    FOREIGN KEY (tenant_id, survey_id, answer_id) REFERENCES surveys.answers (tenant_id, survey_id, id),
    FOREIGN KEY (tenant_id, survey_id, option_id) REFERENCES surveys.options (tenant_id, survey_id, id)
);

INSERT INTO surveys.answers (id, tenant_id, survey_id, participant_id, name, email, received_at)
SELECT p.id, p.tenant_id, p.survey_id, p.id, m.first_name || ' ' || m.last_name, coalesce(m.email, ''), p.responded_at
FROM surveys.participants p
JOIN members m ON m.tenant_id = p.tenant_id AND m.id = p.member_id
WHERE p.responded_at IS NOT NULL;
INSERT INTO surveys.answer_options (tenant_id, survey_id, answer_id, option_id)
SELECT tenant_id, survey_id, participant_id, option_id FROM surveys.response_options;

ALTER TABLE surveys.answers ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON surveys.answers USING (tenant_id = current_tenant());
ALTER TABLE surveys.answer_options ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON surveys.answer_options USING (tenant_id = current_tenant());

-- survey_id is part of both keys, so an answer can only name options of the survey the participant belongs to.
CREATE TABLE surveys.response_options (
    tenant_id       uuid NOT NULL,
    survey_id       uuid NOT NULL,
    participant_id  uuid NOT NULL,
    option_id       uuid NOT NULL,
    PRIMARY KEY (participant_id, option_id),
    FOREIGN KEY (tenant_id, survey_id, participant_id) REFERENCES surveys.participants (tenant_id, survey_id, id),
    FOREIGN KEY (tenant_id, survey_id, option_id) REFERENCES surveys.options (tenant_id, survey_id, id)
);

CREATE TABLE surveys.reminders (
    tenant_id  uuid NOT NULL,
    survey_id  uuid NOT NULL,
    number     integer NOT NULL CHECK (number IN (1, 2)),
    sent_at    timestamptz NOT NULL,
    sent_by    bigint NOT NULL,
    PRIMARY KEY (survey_id, number),
    FOREIGN KEY (tenant_id, survey_id) REFERENCES surveys.surveys (tenant_id, id),
    FOREIGN KEY (tenant_id, sent_by) REFERENCES memberships (tenant_id, user_id)
);

ALTER TABLE surveys.response_options ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON surveys.response_options USING (tenant_id = current_tenant());
ALTER TABLE surveys.reminders ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON surveys.reminders USING (tenant_id = current_tenant());

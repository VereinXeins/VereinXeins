ALTER TABLE tasks.steps
    ADD COLUMN office_id      bigint,
    ADD COLUMN responsible_id bigint,
    ADD COLUMN due_date       date,
    ADD CHECK (office_id IS NULL OR responsible_id IS NULL),
    ADD FOREIGN KEY (tenant_id, office_id) REFERENCES offices (tenant_id, id),
    ADD FOREIGN KEY (tenant_id, responsible_id) REFERENCES memberships (tenant_id, user_id);
CREATE INDEX steps_office_idx ON tasks.steps (tenant_id, office_id);

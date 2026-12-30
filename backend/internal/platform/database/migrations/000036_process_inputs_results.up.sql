-- Fields are copied from the description in code like the steps, so a run keeps asking what it asked at its start.
ALTER TABLE processes.runs
    ADD COLUMN input_fields jsonb NOT NULL DEFAULT '[]',
    ADD COLUMN inputs       jsonb NOT NULL DEFAULT '{}',
    ADD COLUMN channels     text[] NOT NULL DEFAULT '{}';

ALTER TABLE processes.steps
    ADD COLUMN module        text,
    ADD COLUMN result_fields jsonb NOT NULL DEFAULT '[]',
    ADD COLUMN result        jsonb,
    ADD CHECK (result IS NULL OR state = 'done');

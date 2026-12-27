DROP TABLE surveys.answer_options;
DROP TABLE surveys.answers;
UPDATE surveys.participants SET token = uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()) WHERE token IS NULL;
ALTER TABLE surveys.participants ALTER COLUMN token SET NOT NULL;
ALTER TABLE surveys.surveys DROP COLUMN token, DROP COLUMN anonymous;

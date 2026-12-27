ALTER TABLE surveys.answers DROP COLUMN content;
ALTER TABLE surveys.surveys ALTER COLUMN multiple_choice DROP DEFAULT, DROP COLUMN form;

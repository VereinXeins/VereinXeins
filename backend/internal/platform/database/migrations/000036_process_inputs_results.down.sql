ALTER TABLE processes.steps DROP COLUMN result, DROP COLUMN result_fields, DROP COLUMN module;
ALTER TABLE processes.runs DROP COLUMN channels, DROP COLUMN inputs, DROP COLUMN input_fields;

-- The distance to the event date, so that due dates can be worked out again whenever it moves.
ALTER TABLE processes.steps ADD COLUMN due_days integer;
UPDATE processes.steps s SET due_days = s.due_date - r.event_date
FROM processes.runs r WHERE r.tenant_id = s.tenant_id AND r.id = s.run_id;

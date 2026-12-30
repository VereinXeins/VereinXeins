ALTER TABLE tasks.tasks DROP CONSTRAINT tasks_status_check;
ALTER TABLE tasks.tasks ADD CONSTRAINT tasks_status_check CHECK (status IN ('idea', 'open', 'in_progress', 'waiting', 'done', 'discarded'));

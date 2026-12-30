UPDATE tasks.tasks SET status = 'open' WHERE status = 'idea';
ALTER TABLE tasks.tasks DROP CONSTRAINT tasks_status_check;
ALTER TABLE tasks.tasks ADD CONSTRAINT tasks_status_check CHECK (status IN ('open', 'in_progress', 'waiting', 'done', 'discarded'));

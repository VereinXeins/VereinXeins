ALTER TABLE sessions ADD COLUMN last_seen_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE users ADD COLUMN password_set_at timestamptz NOT NULL DEFAULT now();

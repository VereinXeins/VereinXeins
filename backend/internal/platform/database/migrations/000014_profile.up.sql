ALTER TABLE users ADD COLUMN version bigint NOT NULL DEFAULT 1;

-- Separate from users, which every request reads. Personal data: has to go when the account is anonymised.
CREATE TABLE user_pictures (
    user_id      bigint PRIMARY KEY REFERENCES users (id),
    content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
    data         bytea NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 204800),
    updated_at   timestamptz NOT NULL DEFAULT now()
);

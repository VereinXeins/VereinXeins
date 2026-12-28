ALTER TABLE members
    ADD COLUMN email_allowed boolean NOT NULL DEFAULT true,
    -- Empty: no wish known.
    ADD COLUMN preferred_channel text CHECK (preferred_channel IN ('email', 'whatsapp', 'signal', 'in_person'));

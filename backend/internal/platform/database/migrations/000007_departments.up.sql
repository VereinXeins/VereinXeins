ALTER TABLE memberships ADD COLUMN departments text[] NOT NULL DEFAULT '{}'
    CHECK (departments <@ ARRAY['board', 'finance', 'sports', 'youth', 'events', 'work_duties',
                                'public_relations', 'membership', 'facilities', 'sponsoring']);

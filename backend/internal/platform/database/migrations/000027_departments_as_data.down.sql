DROP TABLE membership_departments;
DROP TABLE departments;

UPDATE memberships SET departments = ARRAY(
    SELECT d FROM unnest(departments) AS d
    WHERE d = ANY (ARRAY['board', 'finance', 'sports', 'youth', 'events', 'work_duties',
                         'public_relations', 'membership', 'facilities', 'sponsoring']));
ALTER TABLE memberships ADD CONSTRAINT memberships_departments_check
    CHECK (departments <@ ARRAY['board', 'finance', 'sports', 'youth', 'events', 'work_duties',
                                'public_relations', 'membership', 'facilities', 'sponsoring']);

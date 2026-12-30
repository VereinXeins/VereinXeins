ALTER TABLE members DROP CONSTRAINT members_target_groups_check;
ALTER TABLE members ADD CONSTRAINT members_target_groups_check
    CHECK (target_groups <@ ARRAY['active_child', 'active_youth', 'active_adult', 'hobby_player', 'passive']);

-- Names are unique per tenant without case, so an own department of that name makes room first.
UPDATE departments SET name = name || ' 2', version = version + 1
WHERE NOT standard AND lower(name) = 'vorstandschaft';
UPDATE departments SET name = 'Vorstandschaft', version = version + 1
WHERE standard AND key = 'board';

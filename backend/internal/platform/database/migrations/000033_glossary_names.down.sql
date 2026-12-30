UPDATE departments SET name = name || ' 2', version = version + 1
WHERE NOT standard AND lower(name) = 'vorstand';
UPDATE departments SET name = 'Vorstand', version = version + 1
WHERE standard AND key = 'board';

UPDATE members SET target_groups = array_replace(target_groups, 'active_child', 'active_youth')
WHERE 'active_child' = ANY (target_groups) AND NOT 'active_youth' = ANY (target_groups);
UPDATE members SET target_groups = array_remove(target_groups, 'active_child')
WHERE 'active_child' = ANY (target_groups);
ALTER TABLE members DROP CONSTRAINT members_target_groups_check;
ALTER TABLE members ADD CONSTRAINT members_target_groups_check
    CHECK (target_groups <@ ARRAY['hobby_player', 'active_youth', 'active_adult', 'passive']);

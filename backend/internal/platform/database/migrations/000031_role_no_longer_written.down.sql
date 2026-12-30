UPDATE memberships SET role = CASE WHEN admin THEN 'admin' ELSE 'contributor' END;
ALTER TABLE memberships ALTER COLUMN role DROP DEFAULT;

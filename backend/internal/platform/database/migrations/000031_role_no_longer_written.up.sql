-- This release no longer writes role. The default also tells the previous release to stop adopting it at start.
ALTER TABLE memberships ALTER COLUMN role SET DEFAULT 'contributor';

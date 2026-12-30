-- role stays until the release after next: this release writes both, the previous one only role.
ALTER TABLE memberships ADD COLUMN admin boolean NOT NULL DEFAULT false;
UPDATE memberships SET admin = true WHERE role = 'admin';

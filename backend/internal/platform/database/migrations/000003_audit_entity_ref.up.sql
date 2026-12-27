-- Holds the id of the affected entity as text, because new tables use UUIDs. Older entries keep entity_id.
ALTER TABLE audit_log ADD COLUMN entity_ref text;

-- name: InsertAuditEntry :exec
INSERT INTO audit_log (id, tenant_id, actor_id, action, entity_type, entity_ref, area_id, summary, details)
OVERRIDING SYSTEM VALUE
VALUES (
    -- Clubs see their ids, so entries of a private space must not leave gaps between them.
    nextval(CASE WHEN EXISTS (SELECT 1 FROM tenants t WHERE t.id = sqlc.narg(tenant_id)::uuid AND t.kind = 'private')
        THEN 'private_audit_log_id_seq'::regclass ELSE 'audit_log_id_seq'::regclass END),
    sqlc.narg(tenant_id)::uuid, @actor_id, @action, @entity_type, @entity_ref, @area_id, @summary, @details
);

-- name: ListAuditEntries :many
SELECT a.id, a.occurred_at, a.actor_id, a.action, a.entity_type, a.area_id, a.summary, a.details,
       COALESCE(actor.display_name, a.actor_name)::text AS actor_name,
       COALESCE(a.entity_ref, a.entity_id::text, '')::text AS entity_id,
       COALESCE(subject.display_name, member.first_name || ' ' || member.last_name, '')::text AS subject_name
FROM audit_log a
LEFT JOIN users actor ON actor.id = a.actor_id
LEFT JOIN users subject ON a.entity_type = 'user' AND subject.id::text = a.entity_ref
LEFT JOIN members member ON a.entity_type = 'member' AND member.tenant_id = a.tenant_id AND member.id::text = a.entity_ref
WHERE a.tenant_id = @tenant_id::uuid
  AND (sqlc.narg(before)::bigint IS NULL OR a.id < sqlc.narg(before)::bigint)
ORDER BY a.id DESC
LIMIT @max_rows;

-- name: ListPlatformAuditEntries :many
SELECT a.id, a.occurred_at, a.actor_id, a.action, a.entity_type, a.area_id, a.summary, a.details,
       COALESCE(actor.display_name, a.actor_name)::text AS actor_name,
       COALESCE(a.entity_ref, a.entity_id::text, '')::text AS entity_id,
       COALESCE(subject.display_name, '')::text AS subject_name
FROM audit_log a
LEFT JOIN users actor ON actor.id = a.actor_id
LEFT JOIN users subject ON a.entity_type = 'user' AND subject.id::text = a.entity_ref
WHERE a.tenant_id IS NULL
  AND (sqlc.narg(before)::bigint IS NULL OR a.id < sqlc.narg(before)::bigint)
ORDER BY a.id DESC
LIMIT @max_rows;

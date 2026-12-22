-- name: ListAuditLog :many
SELECT *
FROM audit_log
WHERE (
    sqlc.narg(record_id)::uuid IS NULL
    OR record_id = sqlc.narg(record_id)
    OR parent_id = sqlc.narg(record_id)
  )
  AND (sqlc.narg(record_kinds)::text[] IS NULL OR record_kind = ANY(sqlc.narg(record_kinds)::text[]))
  AND (sqlc.narg(user_ids)::uuid[] IS NULL OR user_id = ANY(sqlc.narg(user_ids)::uuid[]))
  AND (sqlc.narg(actions)::text[] IS NULL OR action::text = ANY(sqlc.narg(actions)::text[]))
  AND (sqlc.narg(request_id)::uuid IS NULL OR request_id = sqlc.narg(request_id))
  AND (sqlc.narg(changed_from)::timestamptz IS NULL OR changed_at >= sqlc.narg(changed_from))
  AND (sqlc.narg(changed_to)::timestamptz IS NULL OR changed_at < sqlc.narg(changed_to))
  AND (sqlc.narg(cursor)::bigint IS NULL OR id < sqlc.narg(cursor))
ORDER BY id DESC
LIMIT sqlc.arg(row_limit);

-- name: ListAuditReferences :many
SELECT record_id::uuid AS record_id, record_kind::text AS record_kind, record_label::text AS record_label, deleted::boolean AS deleted
FROM audit_labels(sqlc.arg(ids)::uuid[])
WHERE record_label IS NOT NULL;

-- name: ListAuditUsers :many
SELECT DISTINCT ON (user_id) user_id::uuid AS user_id, user_name
FROM audit_log
WHERE user_id IS NOT NULL
ORDER BY user_id, id DESC;

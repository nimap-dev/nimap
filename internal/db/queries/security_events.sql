-- name: CreateSecurityEvent :exec
INSERT INTO auth.security_events (kind, user_id, user_name, actor_id, actor_name, ip, user_agent, details)
VALUES (
  sqlc.arg(kind),
  sqlc.narg(user_id),
  coalesce(sqlc.narg(user_name)::text, (SELECT username FROM auth.users WHERE id = sqlc.narg(user_id))),
  sqlc.narg(actor_id),
  (SELECT username FROM auth.users WHERE id = sqlc.narg(actor_id)),
  sqlc.narg(ip),
  sqlc.narg(user_agent),
  sqlc.arg(details)
);

-- name: CreateRejectedAPIKeyEvent :exec
INSERT INTO auth.security_events (kind, user_id, user_name, ip, user_agent, details)
SELECT
  'api_key_rejected',
  sqlc.narg(user_id)::uuid,
  (SELECT username FROM auth.users WHERE id = sqlc.narg(user_id)::uuid),
  sqlc.narg(ip)::inet,
  sqlc.narg(user_agent)::text,
  sqlc.arg(details)::jsonb
WHERE NOT EXISTS (
  SELECT 1
  FROM auth.security_events
  WHERE kind = 'api_key_rejected'
    AND ip IS NOT DISTINCT FROM sqlc.narg(ip)::inet
    AND occurred_at > now() - interval '1 minute'
);

-- name: ListSecurityEvents :many
SELECT *
FROM auth.security_events
WHERE (
    sqlc.narg(user_ids)::uuid[] IS NULL
    OR user_id = ANY(sqlc.narg(user_ids)::uuid[])
    OR actor_id = ANY(sqlc.narg(user_ids)::uuid[])
  )
  AND (sqlc.narg(kinds)::text[] IS NULL OR kind::text = ANY(sqlc.narg(kinds)::text[]))
  AND (sqlc.narg(occurred_from)::timestamptz IS NULL OR occurred_at >= sqlc.narg(occurred_from))
  AND (sqlc.narg(occurred_to)::timestamptz IS NULL OR occurred_at < sqlc.narg(occurred_to))
  AND (sqlc.narg(cursor)::bigint IS NULL OR id < sqlc.narg(cursor))
ORDER BY id DESC
LIMIT sqlc.arg(row_limit);

-- name: ListOwnSecurityEvents :many
SELECT *
FROM auth.security_events
WHERE user_id = sqlc.arg(user_id)::uuid
  AND (sqlc.narg(cursor)::bigint IS NULL OR id < sqlc.narg(cursor))
ORDER BY id DESC
LIMIT sqlc.arg(row_limit);

-- name: ListSecurityEventUsers :many
SELECT DISTINCT ON (u.id) u.id::uuid AS id, u.name
FROM (
  SELECT e.user_id AS id, e.user_name AS name, e.id AS event_id
  FROM auth.security_events e
  WHERE e.user_id IS NOT NULL
  UNION ALL
  SELECT e.actor_id, e.actor_name, e.id
  FROM auth.security_events e
  WHERE e.actor_id IS NOT NULL
) u
ORDER BY u.id, u.event_id DESC;

-- name: DeleteSecurityEventsBefore :execrows
DELETE FROM auth.security_events
WHERE occurred_at < sqlc.arg(before)::timestamptz;

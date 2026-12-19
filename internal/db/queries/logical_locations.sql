-- name: ListLogicalLocations :many
SELECT
  l.id,
  l.code,
  l.name,
  l.status,
  l.is_default,
  l.created_at,
  l.updated_at,
  (
    SELECT count(*)
    FROM device_placements p
    WHERE p.logical_location_id = l.id
      AND p.removed_at IS NULL
  )::bigint AS device_count
FROM logical_locations l
ORDER BY l.is_default DESC, lower(l.name);

-- name: GetLogicalLocation :one
SELECT
  l.id,
  l.code,
  l.name,
  l.status,
  l.is_default,
  l.created_at,
  l.updated_at,
  (
    SELECT count(*)
    FROM device_placements p
    WHERE p.logical_location_id = l.id
      AND p.removed_at IS NULL
  )::bigint AS device_count
FROM logical_locations l
WHERE l.id = sqlc.arg(id);

-- name: CreateLogicalLocation :one
INSERT INTO logical_locations (name)
VALUES (sqlc.arg(name))
RETURNING id;

-- name: UpdateLogicalLocation :one
UPDATE logical_locations
SET
  code = CASE WHEN name = sqlc.arg(name) THEN code END,
  name = sqlc.arg(name),
  updated_at = now()
WHERE id = sqlc.arg(id)
RETURNING id;

-- name: UpdateLogicalLocationStatus :one
UPDATE logical_locations
SET
  status = sqlc.arg(status),
  updated_at = now()
WHERE id = sqlc.arg(id)
RETURNING id;

-- name: ClearDefaultLogicalLocation :exec
UPDATE logical_locations
SET
  is_default = false,
  updated_at = now()
WHERE is_default;

-- name: SetDefaultLogicalLocation :one
UPDATE logical_locations
SET
  is_default = true,
  updated_at = now()
WHERE id = sqlc.arg(id)
RETURNING id;

-- name: DeleteLogicalLocation :execrows
DELETE FROM logical_locations
WHERE id = sqlc.arg(id)
  AND NOT is_default;

-- name: GetLogicalLocationStatus :one
SELECT status
FROM logical_locations
WHERE id = sqlc.arg(id);

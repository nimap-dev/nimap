-- name: GetSpaceImpact :one
WITH RECURSIVE
scope_locations AS (
  SELECT l.id, l.status
  FROM locations l
  WHERE sqlc.arg(kind)::text = 'location'
    AND l.id = sqlc.arg(id)::uuid
  UNION ALL
  SELECT l.id, l.status
  FROM locations l
  JOIN scope_locations s ON l.parent_id = s.id
),
scope_buildings AS (
  SELECT b.id, b.status
  FROM buildings b
  WHERE (sqlc.arg(kind)::text = 'building' AND b.id = sqlc.arg(id)::uuid)
    OR b.location_id IN (SELECT id FROM scope_locations)
),
scope_floors AS (
  SELECT f.id, f.status
  FROM floors f
  WHERE (sqlc.arg(kind)::text = 'floor' AND f.id = sqlc.arg(id)::uuid)
    OR f.building_id IN (SELECT id FROM scope_buildings)
),
scope_rooms AS (
  SELECT r.id, r.status
  FROM rooms r
  WHERE (sqlc.arg(kind)::text = 'room' AND r.id = sqlc.arg(id)::uuid)
    OR r.floor_id IN (SELECT id FROM scope_floors)
)
SELECT
  ARRAY(
    SELECT s.id FROM scope_locations s
    WHERE s.id <> sqlc.arg(id)::uuid AND s.status IN ('planned', 'active')
  )::uuid[] AS location_ids,
  ARRAY(
    SELECT s.id FROM scope_buildings s
    WHERE s.id <> sqlc.arg(id)::uuid AND s.status IN ('planned', 'active')
  )::uuid[] AS building_ids,
  ARRAY(
    SELECT s.id FROM scope_floors s
    WHERE s.id <> sqlc.arg(id)::uuid AND s.status IN ('planned', 'active')
  )::uuid[] AS floor_ids,
  ARRAY(
    SELECT s.id FROM scope_rooms s
    WHERE s.id <> sqlc.arg(id)::uuid AND s.status IN ('planned', 'active')
  )::uuid[] AS room_ids,
  ARRAY(
    SELECT d.id
    FROM device_placements p
    JOIN devices d ON d.id = p.device_id
    WHERE p.removed_at IS NULL
      AND d.status IN ('planned', 'active')
      AND (
        p.floor_id IN (SELECT id FROM scope_floors)
        OR p.room_id IN (SELECT id FROM scope_rooms)
      )
  )::uuid[] AS device_ids;

-- name: SetLocationsStatus :exec
UPDATE locations
SET
  status = sqlc.arg(status),
  updated_at = now()
WHERE id = ANY(sqlc.arg(ids)::uuid[]);

-- name: SetBuildingsStatus :exec
UPDATE buildings
SET
  status = sqlc.arg(status),
  updated_at = now()
WHERE id = ANY(sqlc.arg(ids)::uuid[]);

-- name: SetFloorsStatus :exec
UPDATE floors
SET
  status = sqlc.arg(status),
  updated_at = now()
WHERE id = ANY(sqlc.arg(ids)::uuid[]);

-- name: SetRoomsStatus :exec
UPDATE rooms
SET
  status = sqlc.arg(status),
  updated_at = now()
WHERE id = ANY(sqlc.arg(ids)::uuid[]);

-- name: SetDevicesStatus :exec
UPDATE devices
SET
  status = sqlc.arg(status),
  updated_at = now()
WHERE id = ANY(sqlc.arg(ids)::uuid[]);

-- name: GetRoom :one
SELECT
  r.id,
  r.floor_id,
  r.room_type_id,
  r.name,
  r.number,
  r.description,
  r.department,
  r.notes,
  COALESCE(ST_AsGeoJSON(r.outline)::text, '')::text AS outline,
  r.status,
  r.created_at,
  r.updated_at,
  rt.code AS room_type_code,
  rt.name AS room_type_name,
  rt.icon AS room_type_icon,
  f.name AS floor_name,
  f.number AS floor_number,
  f.building_id,
  b.name AS building_name
FROM rooms r
JOIN floors f ON f.id = r.floor_id
JOIN buildings b ON b.id = f.building_id
LEFT JOIN room_types rt ON rt.id = r.room_type_id
WHERE r.id = sqlc.arg(id);

-- name: ListRooms :many
SELECT
  r.id,
  r.floor_id,
  r.room_type_id,
  r.name,
  r.number,
  r.description,
  r.department,
  r.notes,
  COALESCE(ST_AsGeoJSON(r.outline)::text, '')::text AS outline,
  r.status,
  r.created_at,
  r.updated_at,
  rt.code AS room_type_code,
  rt.name AS room_type_name,
  rt.icon AS room_type_icon,
  f.name AS floor_name,
  f.number AS floor_number,
  f.building_id,
  b.name AS building_name
FROM rooms r
JOIN floors f ON f.id = r.floor_id
JOIN buildings b ON b.id = f.building_id
LEFT JOIN room_types rt ON rt.id = r.room_type_id
WHERE r.status::text = ANY(sqlc.arg(statuses)::text[])
  AND (
    sqlc.narg(floor_id)::uuid IS NULL
    OR r.floor_id = sqlc.narg(floor_id)::uuid
  )
  AND (
    sqlc.narg(building_id)::uuid IS NULL
    OR f.building_id = sqlc.narg(building_id)::uuid
  )
  AND (
    sqlc.narg(room_type_id)::uuid IS NULL
    OR r.room_type_id = sqlc.narg(room_type_id)::uuid
  )
ORDER BY f.number, lower(coalesce(r.number, '')), lower(r.name);

-- name: CreateRoom :one
INSERT INTO rooms (
  floor_id,
  room_type_id,
  name,
  number,
  description,
  department,
  notes,
  outline,
  status
)
VALUES (
  sqlc.arg(floor_id),
  sqlc.narg(room_type_id),
  sqlc.arg(name),
  sqlc.narg(number),
  sqlc.narg(description),
  sqlc.narg(department),
  sqlc.narg(notes),
  ST_GeomFromGeoJSON(sqlc.narg(outline)::text),
  sqlc.arg(status)
)
RETURNING id;

-- name: UpdateRoom :one
UPDATE rooms
SET
  room_type_id = sqlc.narg(room_type_id),
  name = sqlc.arg(name),
  number = sqlc.narg(number),
  description = sqlc.narg(description),
  department = sqlc.narg(department),
  notes = sqlc.narg(notes),
  outline = ST_GeomFromGeoJSON(sqlc.narg(outline)::text),
  updated_at = now()
WHERE id = sqlc.arg(id)
RETURNING id;

-- name: UpdateRoomStatus :one
UPDATE rooms
SET
  status = sqlc.arg(status),
  updated_at = now()
WHERE id = sqlc.arg(id)
RETURNING id;

-- name: DeleteRoom :execrows
DELETE FROM rooms
WHERE id = sqlc.arg(id);

-- name: CountRoomsOnFloor :one
SELECT count(*)
FROM rooms
WHERE floor_id = sqlc.arg(floor_id);

-- name: PrepareRoomOutlines :many
SELECT DISTINCT ON (c.position)
  c.position::int AS position,
  ST_AsGeoJSON(s.outline)::text AS outline,
  ST_Area(s.outline::geography)::float8 AS area,
  o.id AS overlaps_room_id
FROM unnest(sqlc.arg(outlines)::text[]) WITH ORDINALITY AS c(outline, position)
CROSS JOIN LATERAL (
  SELECT ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_GeomFromGeoJSON(c.outline)), 3)) AS outline
) v
CROSS JOIN unnest(ARRAY[0, 0.0000005, 0.000002, 0.00001, 0.00005]::float8[]) AS k(tolerance)
CROSS JOIN LATERAL (
  SELECT CASE
    WHEN k.tolerance = 0 THEN v.outline
    ELSE ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SimplifyPreserveTopology(v.outline, k.tolerance)), 3))
  END AS outline
) s
LEFT JOIN LATERAL (
  SELECT r.id
  FROM rooms r
  WHERE r.floor_id = sqlc.arg(floor_id)
    AND r.status <> 'archived'
    AND r.outline && s.outline
    AND ST_Area(ST_Intersection(r.outline, s.outline)) > 0.5 * ST_Area(s.outline)
  ORDER BY ST_Area(ST_Intersection(r.outline, s.outline)) DESC
  LIMIT 1
) o ON true
WHERE (k.tolerance = 0 OR ST_NPoints(v.outline) > 5000)
  AND NOT ST_IsEmpty(s.outline)
  AND ST_IsValid(s.outline)
  AND ST_NPoints(s.outline) BETWEEN 4 AND 5000
ORDER BY c.position, k.tolerance;

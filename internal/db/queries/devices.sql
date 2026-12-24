-- name: GetDevice :one
SELECT
  sqlc.embed(d),
  sqlc.embed(dt),
  dm.name AS model_name,
  dm.display_name AS model_display_name,
  dm.variant AS model_variant,
  dm.part_number AS model_part_number,
  m.id AS manufacturer_id,
  m.name AS manufacturer_name,
  p.floor_id AS placement_floor_id,
  f.name AS placement_floor_name,
  f.number AS placement_floor_number,
  f.building_id AS placement_building_id,
  b.name AS placement_building_name,
  p.room_id AS placement_room_id,
  r.name AS placement_room_name,
  r.number AS placement_room_number,
  COALESCE(ST_AsGeoJSON(p.position)::text, '')::text AS placement_position,
  p.placed_at AS placement_placed_at,
  l.id AS logical_location_id,
  l.code AS logical_location_code,
  l.name AS logical_location_name,
  sn.id AS subnet_id,
  sn.prefix AS subnet_prefix,
  sn.name AS subnet_name,
  sv.id AS subnet_vlan_id,
  sv.number AS subnet_vlan_number,
  sv.name AS subnet_vlan_name,
  sv.status AS subnet_vlan_status
FROM devices d
LEFT JOIN device_models dm ON dm.id = d.device_model_id
LEFT JOIN manufacturers m ON m.id = dm.manufacturer_id
JOIN device_types dt ON dt.id = coalesce(dm.device_type_id, d.device_type_id)
LEFT JOIN device_placements p ON p.device_id = d.id AND p.removed_at IS NULL
LEFT JOIN floors f ON f.id = p.floor_id
LEFT JOIN buildings b ON b.id = f.building_id
LEFT JOIN rooms r ON r.id = p.room_id
LEFT JOIN logical_locations l ON l.id = p.logical_location_id
LEFT JOIN subnets sn ON sn.id = (
  SELECT s.id
  FROM subnets s
  WHERE s.prefix >>= d.management_ip
  ORDER BY masklen(s.prefix) DESC
  LIMIT 1
)
LEFT JOIN vlans sv ON sv.id = sn.vlan_id
WHERE d.id = sqlc.arg(id);

-- name: ListDevices :many
SELECT
  sqlc.embed(d),
  sqlc.embed(dt),
  dm.name AS model_name,
  dm.display_name AS model_display_name,
  dm.variant AS model_variant,
  dm.part_number AS model_part_number,
  m.id AS manufacturer_id,
  m.name AS manufacturer_name,
  p.floor_id AS placement_floor_id,
  f.name AS placement_floor_name,
  f.number AS placement_floor_number,
  f.building_id AS placement_building_id,
  b.name AS placement_building_name,
  p.room_id AS placement_room_id,
  r.name AS placement_room_name,
  r.number AS placement_room_number,
  COALESCE(ST_AsGeoJSON(p.position)::text, '')::text AS placement_position,
  p.placed_at AS placement_placed_at,
  l.id AS logical_location_id,
  l.code AS logical_location_code,
  l.name AS logical_location_name,
  sn.id AS subnet_id,
  sn.prefix AS subnet_prefix,
  sn.name AS subnet_name,
  sv.id AS subnet_vlan_id,
  sv.number AS subnet_vlan_number,
  sv.name AS subnet_vlan_name,
  sv.status AS subnet_vlan_status
FROM devices d
LEFT JOIN device_models dm ON dm.id = d.device_model_id
LEFT JOIN manufacturers m ON m.id = dm.manufacturer_id
JOIN device_types dt ON dt.id = coalesce(dm.device_type_id, d.device_type_id)
LEFT JOIN device_placements p ON p.device_id = d.id AND p.removed_at IS NULL
LEFT JOIN floors f ON f.id = p.floor_id
LEFT JOIN buildings b ON b.id = f.building_id
LEFT JOIN rooms r ON r.id = p.room_id
LEFT JOIN logical_locations l ON l.id = p.logical_location_id
LEFT JOIN subnets sn ON sn.id = (
  SELECT s.id
  FROM subnets s
  WHERE s.prefix >>= d.management_ip
  ORDER BY masklen(s.prefix) DESC
  LIMIT 1
)
LEFT JOIN vlans sv ON sv.id = sn.vlan_id
WHERE d.status::text = ANY(sqlc.arg(statuses)::text[])
  AND (
    sqlc.narg(code)::text IS NULL
    OR lower(d.code) = lower(sqlc.narg(code)::text)
  )
  AND (
    sqlc.narg(inventory_number)::text IS NULL
    OR lower(d.inventory_number) = lower(sqlc.narg(inventory_number)::text)
  )
  AND (
    sqlc.narg(device_type_ids)::uuid[] IS NULL
    OR dt.id = ANY(sqlc.narg(device_type_ids)::uuid[])
  )
  AND (
    sqlc.narg(device_model_ids)::uuid[] IS NULL
    OR d.device_model_id = ANY(sqlc.narg(device_model_ids)::uuid[])
  )
  AND (
    sqlc.narg(manufacturer_ids)::uuid[] IS NULL
    OR m.id = ANY(sqlc.narg(manufacturer_ids)::uuid[])
  )
  AND (
    sqlc.narg(floor_id)::uuid IS NULL
    OR p.floor_id = sqlc.narg(floor_id)::uuid
  )
  AND (
    sqlc.narg(room_ids)::uuid[] IS NULL
    OR p.room_id = ANY(sqlc.narg(room_ids)::uuid[])
  )
  AND (
    sqlc.narg(building_id)::uuid IS NULL
    OR f.building_id = sqlc.narg(building_id)::uuid
  )
  AND (
    (
      sqlc.narg(placements)::text[] IS NULL
      AND sqlc.narg(logical_location_ids)::uuid[] IS NULL
    )
    OR (
      CASE
        WHEN p.floor_id IS NOT NULL THEN 'floor'
        WHEN p.logical_location_id IS NOT NULL THEN 'logical'
        ELSE 'none'
      END
    ) = ANY(sqlc.narg(placements)::text[])
    OR p.logical_location_id = ANY(sqlc.narg(logical_location_ids)::uuid[])
  )
  AND (
    sqlc.narg(tag_ids)::uuid[] IS NULL
    OR EXISTS (
      SELECT 1
      FROM device_tags dtg
      WHERE dtg.device_id = d.id
        AND dtg.tag_id = ANY(sqlc.narg(tag_ids)::uuid[])
    )
  )
ORDER BY lower(d.code);

-- name: ListDeviceLabels :many
SELECT id, code, name, inventory_number
FROM devices
WHERE id = ANY(sqlc.arg(ids)::uuid[]);

-- name: AllocateDeviceCode :one
UPDATE device_types
SET code_next = device_code_first_free(code_prefix, code_next) + 1
WHERE id = coalesce(
  sqlc.narg(device_type_id)::uuid,
  (SELECT device_type_id FROM device_models WHERE id = sqlc.narg(device_model_id)::uuid)
)
RETURNING device_code_format(code_prefix, code_next - 1)::text AS code;

-- name: AllocateInventoryNumber :one
UPDATE inventory_counter
SET next = inventory_number_first_free(sqlc.arg(prefix)::text, next) + 1
RETURNING inventory_number_format(sqlc.arg(prefix)::text, next - 1)::text AS inventory_number;

-- name: CreateDevice :one
INSERT INTO devices (
  code,
  name,
  physical_label,
  device_model_id,
  device_type_id,
  serial_number,
  inventory_number,
  management_ip,
  hostname,
  notes,
  status
)
VALUES (
  sqlc.arg(code),
  sqlc.arg(name),
  sqlc.narg(physical_label),
  sqlc.narg(device_model_id),
  sqlc.narg(device_type_id),
  sqlc.narg(serial_number),
  sqlc.arg(inventory_number),
  sqlc.narg(management_ip),
  sqlc.narg(hostname),
  sqlc.narg(notes),
  sqlc.arg(status)
)
RETURNING id;

-- name: UpdateDevice :one
UPDATE devices
SET
  code = sqlc.arg(code),
  name = sqlc.arg(name),
  physical_label = sqlc.narg(physical_label),
  device_model_id = sqlc.narg(device_model_id),
  device_type_id = sqlc.narg(device_type_id),
  serial_number = sqlc.narg(serial_number),
  management_ip = sqlc.narg(management_ip),
  hostname = sqlc.narg(hostname),
  notes = sqlc.narg(notes),
  updated_at = now()
WHERE id = sqlc.arg(id)
RETURNING id;

-- name: UpdateDeviceStatus :one
UPDATE devices
SET
  status = sqlc.arg(status),
  updated_at = now()
WHERE id = sqlc.arg(id)
RETURNING id;

-- name: DeleteDevice :execrows
DELETE FROM devices
WHERE id = sqlc.arg(id);

-- name: CountDevicesWithModel :one
SELECT count(*)
FROM devices
WHERE device_model_id = sqlc.arg(device_model_id);

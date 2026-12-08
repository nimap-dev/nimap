-- name: ListSubnets :many
SELECT
  sqlc.embed(s),
  parent.id AS parent_id,
  v.number AS vlan_number,
  v.name AS vlan_name,
  v.status AS vlan_status,
  l.name AS location_name,
  b.name AS building_name
FROM subnets s
LEFT JOIN subnets parent ON parent.id = (
  SELECT p.id
  FROM subnets p
  WHERE p.prefix >> s.prefix
  ORDER BY masklen(p.prefix) DESC
  LIMIT 1
)
LEFT JOIN vlans v ON v.id = s.vlan_id
LEFT JOIN locations l ON l.id = s.location_id
LEFT JOIN buildings b ON b.id = s.building_id
ORDER BY family(s.prefix), s.prefix;

-- name: GetSubnet :one
SELECT
  sqlc.embed(s),
  parent.id AS parent_id,
  v.number AS vlan_number,
  v.name AS vlan_name,
  v.status AS vlan_status,
  l.name AS location_name,
  b.name AS building_name
FROM subnets s
LEFT JOIN subnets parent ON parent.id = (
  SELECT p.id
  FROM subnets p
  WHERE p.prefix >> s.prefix
  ORDER BY masklen(p.prefix) DESC
  LIMIT 1
)
LEFT JOIN vlans v ON v.id = s.vlan_id
LEFT JOIN locations l ON l.id = s.location_id
LEFT JOIN buildings b ON b.id = s.building_id
WHERE s.id = sqlc.arg(id);

-- name: GetSubnetByPrefix :one
SELECT id
FROM subnets
WHERE prefix = sqlc.arg(prefix)::cidr;

-- name: CreateSubnet :one
INSERT INTO subnets (
  prefix,
  name,
  purpose,
  description,
  vlan_id,
  location_id,
  building_id,
  gateway,
  dhcp_first,
  dhcp_last,
  status
)
VALUES (
  sqlc.arg(prefix),
  sqlc.narg(name),
  sqlc.narg(purpose),
  sqlc.narg(description),
  sqlc.narg(vlan_id),
  sqlc.narg(location_id),
  sqlc.narg(building_id),
  sqlc.narg(gateway),
  sqlc.narg(dhcp_first),
  sqlc.narg(dhcp_last),
  sqlc.arg(status)
)
RETURNING id;

-- name: UpdateSubnet :one
UPDATE subnets
SET
  prefix = sqlc.arg(prefix),
  name = sqlc.narg(name),
  purpose = sqlc.narg(purpose),
  description = sqlc.narg(description),
  vlan_id = sqlc.narg(vlan_id),
  location_id = sqlc.narg(location_id),
  building_id = sqlc.narg(building_id),
  gateway = sqlc.narg(gateway),
  dhcp_first = sqlc.narg(dhcp_first),
  dhcp_last = sqlc.narg(dhcp_last),
  updated_at = now()
WHERE id = sqlc.arg(id)
RETURNING id;

-- name: UpdateSubnetStatus :one
UPDATE subnets
SET
  status = sqlc.arg(status),
  updated_at = now()
WHERE id = sqlc.arg(id)
RETURNING id;

-- name: DeleteSubnet :execrows
DELETE FROM subnets
WHERE id = sqlc.arg(id);

-- name: ListSubnetReservedRanges :many
SELECT
  id,
  subnet_id,
  first_address,
  last_address,
  description
FROM subnet_reserved_ranges
WHERE sqlc.narg(subnet_id)::uuid IS NULL
  OR subnet_id = sqlc.narg(subnet_id)::uuid
ORDER BY subnet_id, first_address;

-- name: DeleteSubnetReservedRanges :exec
DELETE FROM subnet_reserved_ranges
WHERE subnet_id = sqlc.arg(subnet_id);

-- name: InsertSubnetReservedRange :exec
INSERT INTO subnet_reserved_ranges (
  subnet_id,
  first_address,
  last_address,
  description
)
VALUES (
  sqlc.arg(subnet_id),
  sqlc.arg(first_address),
  sqlc.arg(last_address),
  sqlc.narg(description)
);

-- name: ListAddressedDevices :many
SELECT
  d.id,
  d.code,
  d.name,
  d.status,
  d.management_ip::inet AS management_ip
FROM devices d
WHERE d.management_ip IS NOT NULL
  AND d.status IN ('planned', 'active')
ORDER BY d.management_ip;

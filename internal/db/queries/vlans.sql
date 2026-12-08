-- name: GetVLAN :one
SELECT
  sqlc.embed(v),
  (SELECT count(*) FROM subnets s WHERE s.vlan_id = v.id) AS subnet_count
FROM vlans v
WHERE v.id = sqlc.arg(id);

-- name: ListVLANs :many
SELECT
  sqlc.embed(v),
  (SELECT count(*) FROM subnets s WHERE s.vlan_id = v.id) AS subnet_count
FROM vlans v
WHERE v.status::text = ANY(sqlc.arg(statuses)::text[])
ORDER BY v.number;

-- name: CreateVLAN :one
INSERT INTO vlans (
  number,
  name,
  description,
  status
)
VALUES (
  sqlc.arg(number),
  sqlc.arg(name),
  sqlc.narg(description),
  sqlc.arg(status)
)
RETURNING id;

-- name: UpdateVLAN :one
UPDATE vlans
SET
  number = sqlc.arg(number),
  name = sqlc.arg(name),
  description = sqlc.narg(description),
  updated_at = now()
WHERE id = sqlc.arg(id)
RETURNING id;

-- name: UpdateVLANStatus :one
UPDATE vlans
SET
  status = sqlc.arg(status),
  updated_at = now()
WHERE id = sqlc.arg(id)
RETURNING id;

-- name: DeleteVLAN :execrows
DELETE FROM vlans
WHERE id = sqlc.arg(id);

-- name: CountSubnetsWithVLAN :one
SELECT count(*)
FROM subnets
WHERE vlan_id = sqlc.arg(vlan_id);

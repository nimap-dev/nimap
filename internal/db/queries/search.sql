-- name: Search :many
WITH term AS (
  SELECT search_text(sqlc.arg(query)::text) AS value
),
matches AS (
  SELECT
    'manufacturer'::text AS kind,
    m.id,
    m.name AS title,
    NULL::text AS code,
    NULL::text AS detail,
    NULL::text AS status,
    NULL::text AS icon,
    NULL::text AS color,
    NULL::text AS tag_kind,
    NULL::uuid AS building_id,
    NULL::text AS building_name,
    NULL::uuid AS floor_id,
    NULL::text AS floor_name,
    NULL::uuid AS room_id,
    NULL::text AS room_name,
    'name'::text AS field,
    m.name AS value,
    CASE
      WHEN search_text(m.name) = term.value THEN 0
      WHEN starts_with(search_text(m.name), term.value) THEN 1
      ELSE 2
    END AS rank
  FROM manufacturers m
  CROSS JOIN term
  WHERE strpos(search_text(m.name), term.value) > 0

  UNION ALL

  SELECT
    'device', d.id, d.name, d.code, coalesce(dm.display_name, dm.name), d.status::text,
    dt.icon, dt.color, NULL,
    b.id, b.name, f.id, f.name, r.id, r.name,
    hit.field, hit.value, hit.rank
  FROM devices d
  CROSS JOIN term
  LEFT JOIN device_models dm ON dm.id = d.device_model_id
  LEFT JOIN manufacturers m ON m.id = dm.manufacturer_id
  JOIN device_types dt ON dt.id = coalesce(dm.device_type_id, d.device_type_id)
  LEFT JOIN device_placements p ON p.device_id = d.id AND p.removed_at IS NULL
  LEFT JOIN floors f ON f.id = p.floor_id
  LEFT JOIN buildings b ON b.id = f.building_id
  LEFT JOIN rooms r ON r.id = p.room_id
  CROSS JOIN LATERAL (
    SELECT
      fields.position,
      fields.field,
      fields.value,
      fields.weight + CASE
        WHEN search_text(fields.value) = term.value THEN 0
        WHEN starts_with(search_text(fields.value), term.value) THEN 1
        ELSE 2
      END AS rank
    FROM (
      SELECT 1 AS position, 'code'::text AS field, d.code::text AS value, true AS anywhere, 0 AS weight
      UNION ALL SELECT 2, 'ip', host(d.management_ip), false, 0
      UNION ALL SELECT 3, 'serialNumber', d.serial_number, true, 0
      UNION ALL SELECT 4, 'inventoryNumber', d.inventory_number, true, 0
      UNION ALL SELECT 5, 'physicalLabel', d.physical_label, true, 0
      UNION ALL SELECT 6, 'hostname', d.hostname, true, 0
      UNION ALL SELECT 7, 'name', d.name, true, 0
      UNION ALL SELECT 8, 'model', coalesce(dm.display_name, dm.name), true, 3
      UNION ALL SELECT 9, 'manufacturer', m.name, true, 3
    ) AS fields
    WHERE CASE
      WHEN fields.anywhere THEN strpos(search_text(fields.value), term.value) > 0
      ELSE starts_with(search_text(fields.value), term.value)
    END
    ORDER BY 4, 1
    LIMIT 1
  ) hit
  WHERE d.status::text = ANY(sqlc.arg(statuses)::text[])

  UNION ALL

  SELECT
    'location', l.id, l.name, NULL, l.address_city, l.status::text,
    NULL, NULL, NULL,
    NULL, NULL, NULL, NULL, NULL, NULL,
    hit.field, hit.value, hit.rank
  FROM locations l
  CROSS JOIN term
  CROSS JOIN LATERAL (
    SELECT
      fields.position,
      fields.field,
      fields.value,
      fields.weight + CASE
        WHEN search_text(fields.value) = term.value THEN 0
        WHEN starts_with(search_text(fields.value), term.value) THEN 1
        ELSE 2
      END AS rank
    FROM (
      SELECT 1 AS position, 'name'::text AS field, l.name::text AS value, 0 AS weight
      UNION ALL SELECT 2, 'address', l.address_street, 3
      UNION ALL SELECT 3, 'address', l.address_city, 3
    ) AS fields
    WHERE strpos(search_text(fields.value), term.value) > 0
    ORDER BY 4, 1
    LIMIT 1
  ) hit
  WHERE l.status::text = ANY(sqlc.arg(statuses)::text[])

  UNION ALL

  SELECT
    'building', b.id, b.name, NULL, l.name, b.status::text,
    NULL, NULL, NULL,
    b.id, b.name, NULL, NULL, NULL, NULL,
    'name', b.name,
    CASE
      WHEN search_text(b.name) = term.value THEN 0
      WHEN starts_with(search_text(b.name), term.value) THEN 1
      ELSE 2
    END
  FROM buildings b
  CROSS JOIN term
  LEFT JOIN locations l ON l.id = b.location_id
  WHERE b.status::text = ANY(sqlc.arg(statuses)::text[])
    AND strpos(search_text(b.name), term.value) > 0

  UNION ALL

  SELECT
    'floor', f.id, f.name, NULL, NULL, f.status::text,
    NULL, NULL, NULL,
    b.id, b.name, f.id, f.name, NULL, NULL,
    'name', f.name,
    CASE
      WHEN search_text(f.name) = term.value THEN 0
      WHEN starts_with(search_text(f.name), term.value) THEN 1
      ELSE 2
    END
  FROM floors f
  CROSS JOIN term
  JOIN buildings b ON b.id = f.building_id
  WHERE f.status::text = ANY(sqlc.arg(statuses)::text[])
    AND strpos(search_text(f.name), term.value) > 0

  UNION ALL

  SELECT
    'room', r.id, r.name, r.number, NULL, r.status::text,
    rt.icon, NULL, NULL,
    b.id, b.name, f.id, f.name, r.id, r.name,
    hit.field, hit.value, hit.rank
  FROM rooms r
  CROSS JOIN term
  JOIN floors f ON f.id = r.floor_id
  JOIN buildings b ON b.id = f.building_id
  LEFT JOIN room_types rt ON rt.id = r.room_type_id
  CROSS JOIN LATERAL (
    SELECT
      fields.position,
      fields.field,
      fields.value,
      CASE
        WHEN search_text(fields.value) = term.value THEN 0
        WHEN starts_with(search_text(fields.value), term.value) THEN 1
        ELSE 2
      END AS rank
    FROM (
      SELECT 1 AS position, 'number'::text AS field, r.number::text AS value
      UNION ALL SELECT 2, 'name', r.name
    ) AS fields
    WHERE strpos(search_text(fields.value), term.value) > 0
    ORDER BY 4, 1
    LIMIT 1
  ) hit
  WHERE r.status::text = ANY(sqlc.arg(statuses)::text[])

  UNION ALL

  SELECT
    'deviceModel', dm.id, coalesce(dm.display_name, dm.name), NULL, m.name, dm.status::text,
    dt.icon, dt.color, NULL,
    NULL, NULL, NULL, NULL, NULL, NULL,
    hit.field, hit.value, hit.rank
  FROM device_models dm
  CROSS JOIN term
  JOIN manufacturers m ON m.id = dm.manufacturer_id
  JOIN device_types dt ON dt.id = dm.device_type_id
  CROSS JOIN LATERAL (
    SELECT
      fields.position,
      fields.field,
      fields.value,
      CASE
        WHEN search_text(fields.value) = term.value THEN 0
        WHEN starts_with(search_text(fields.value), term.value) THEN 1
        ELSE 2
      END AS rank
    FROM (
      SELECT 1 AS position, 'name'::text AS field, dm.display_name::text AS value
      UNION ALL SELECT 2, 'name', dm.name
      UNION ALL SELECT 3, 'partNumber', dm.part_number
      UNION ALL SELECT 4, 'name', m.name || ' ' || dm.name
    ) AS fields
    WHERE strpos(search_text(fields.value), term.value) > 0
    ORDER BY 4, 1
    LIMIT 1
  ) hit
  WHERE dm.status::text = ANY(sqlc.arg(statuses)::text[])

  UNION ALL

  SELECT
    'vlan', v.id, v.name, v.number::text, NULL, v.status::text,
    NULL, NULL, NULL,
    NULL, NULL, NULL, NULL, NULL, NULL,
    hit.field, hit.value, hit.rank
  FROM vlans v
  CROSS JOIN term
  CROSS JOIN LATERAL (
    SELECT
      fields.position,
      fields.field,
      fields.value,
      CASE
        WHEN search_text(fields.value) = term.value THEN 0
        WHEN starts_with(search_text(fields.value), term.value) THEN 1
        ELSE 2
      END AS rank
    FROM (
      SELECT 1 AS position, 'number'::text AS field, v.number::text AS value, false AS anywhere
      UNION ALL SELECT 2, 'name', v.name, true
    ) AS fields
    WHERE CASE
      WHEN fields.anywhere THEN strpos(search_text(fields.value), term.value) > 0
      ELSE starts_with(search_text(fields.value), term.value)
    END
    ORDER BY 4, 1
    LIMIT 1
  ) hit
  WHERE v.status::text = ANY(sqlc.arg(statuses)::text[])

  UNION ALL

  SELECT
    'subnet', s.id, s.prefix::text, NULL, s.name, s.status::text,
    NULL, NULL, NULL,
    NULL, NULL, NULL, NULL, NULL, NULL,
    hit.field, hit.value, hit.rank
  FROM subnets s
  CROSS JOIN term
  CROSS JOIN LATERAL (
    SELECT
      fields.position,
      fields.field,
      fields.value,
      CASE
        WHEN search_text(fields.value) = term.value THEN 0
        WHEN starts_with(search_text(fields.value), term.value) THEN 1
        ELSE 2
      END AS rank
    FROM (
      SELECT 1 AS position, 'prefix'::text AS field, s.prefix::text AS value, false AS anywhere
      UNION ALL SELECT 2, 'name', s.name, true
    ) AS fields
    WHERE CASE
      WHEN fields.anywhere THEN strpos(search_text(fields.value), term.value) > 0
      ELSE starts_with(search_text(fields.value), term.value)
    END
    ORDER BY 4, 1
    LIMIT 1
  ) hit
  WHERE s.status::text = ANY(sqlc.arg(statuses)::text[])

  UNION ALL

  SELECT
    'subnet', s.id, s.prefix::text, NULL, s.name, s.status::text,
    NULL, NULL, NULL,
    NULL, NULL, NULL, NULL, NULL, NULL,
    'contains', host(sqlc.narg(address)::inet), 0
  FROM subnets s
  WHERE s.id = (
    SELECT inner_subnet.id
    FROM subnets inner_subnet
    WHERE inner_subnet.prefix >>= sqlc.narg(address)::inet
      AND inner_subnet.status::text = ANY(sqlc.arg(statuses)::text[])
    ORDER BY masklen(inner_subnet.prefix) DESC
    LIMIT 1
  )

  UNION ALL

  SELECT
    'tag', t.id, t.name, NULL, NULL, NULL,
    NULL, t.color::text, t.kind::text,
    NULL, NULL, NULL, NULL, NULL, NULL,
    'name', t.name,
    CASE
      WHEN search_text(t.name) = term.value THEN 0
      WHEN starts_with(search_text(t.name), term.value) THEN 1
      ELSE 2
    END
  FROM tags t
  CROSS JOIN term
  WHERE strpos(search_text(t.name), term.value) > 0
),
best AS (
  SELECT DISTINCT ON (matches.kind, matches.id) matches.*
  FROM matches
  ORDER BY matches.kind, matches.id, matches.rank
),
ranked AS (
  SELECT
    best.*,
    row_number() OVER (
      PARTITION BY best.kind
      ORDER BY best.rank, lower(best.title)
    ) AS kind_position
  FROM best
)
SELECT
  ranked.kind::text AS kind,
  ranked.id::uuid AS id,
  ranked.title::text AS title,
  ranked.code,
  ranked.detail,
  ranked.status,
  ranked.icon,
  ranked.color,
  ranked.tag_kind,
  ranked.building_id,
  ranked.building_name,
  ranked.floor_id,
  ranked.floor_name,
  ranked.room_id,
  ranked.room_name,
  ranked.field::text AS field,
  ranked.value::text AS value,
  ranked.rank::int AS rank
FROM ranked
WHERE ranked.kind_position <= sqlc.arg(per_kind)::int
ORDER BY ranked.rank, lower(ranked.title);

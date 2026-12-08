-- +goose Up
CREATE TABLE subnets (
  id UUID PRIMARY KEY DEFAULT uuidv7(),

  prefix cidr NOT NULL,
  name text,
  purpose text,
  description text,

  vlan_id UUID
    CONSTRAINT subnet_vlan_fk
    REFERENCES vlans(id) ON DELETE RESTRICT,
  location_id UUID
    CONSTRAINT subnet_location_fk
    REFERENCES locations(id) ON DELETE RESTRICT,
  building_id UUID
    CONSTRAINT subnet_building_fk
    REFERENCES buildings(id) ON DELETE RESTRICT,

  gateway inet,
  dhcp_first inet,
  dhcp_last inet,

  status lifecycle_status NOT NULL DEFAULT 'active',

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT subnet_name_not_blank
    CHECK (name IS NULL OR length(trim(name)) > 0),
  CONSTRAINT subnet_purpose_not_blank
    CHECK (purpose IS NULL OR length(trim(purpose)) > 0),
  CONSTRAINT subnet_description_not_blank
    CHECK (description IS NULL OR length(trim(description)) > 0),
  CONSTRAINT subnet_one_place
    CHECK (num_nonnulls(location_id, building_id) <= 1),
  CONSTRAINT subnet_gateway_inside
    CHECK (gateway IS NULL OR (gateway <<= prefix AND masklen(gateway) = CASE family(gateway) WHEN 4 THEN 32 ELSE 128 END)),
  CONSTRAINT subnet_dhcp_both
    CHECK ((dhcp_first IS NULL) = (dhcp_last IS NULL)),
  CONSTRAINT subnet_dhcp_inside
    CHECK (
      dhcp_first IS NULL
      OR (
        dhcp_first <<= prefix
        AND dhcp_last <<= prefix
        AND masklen(dhcp_first) = CASE family(dhcp_first) WHEN 4 THEN 32 ELSE 128 END
        AND masklen(dhcp_last) = CASE family(dhcp_last) WHEN 4 THEN 32 ELSE 128 END
        AND dhcp_first <= dhcp_last
      )
    )
);

CREATE UNIQUE INDEX subnet_prefix_unique
  ON subnets (prefix);

CREATE INDEX subnet_prefix_gist
  ON subnets USING gist (prefix inet_ops);

CREATE INDEX subnet_vlan_id_idx
  ON subnets (vlan_id);

CREATE INDEX subnet_location_id_idx
  ON subnets (location_id);

CREATE INDEX subnet_building_id_idx
  ON subnets (building_id);

CREATE INDEX subnet_status_idx
  ON subnets (status);

CREATE TABLE subnet_reserved_ranges (
  id UUID PRIMARY KEY DEFAULT uuidv7(),

  subnet_id UUID NOT NULL
    CONSTRAINT subnet_reserved_range_subnet_fk
    REFERENCES subnets(id) ON DELETE CASCADE,

  first_address inet NOT NULL,
  last_address inet NOT NULL,
  description text,

  CONSTRAINT subnet_reserved_range_hosts
    CHECK (
      masklen(first_address) = CASE family(first_address) WHEN 4 THEN 32 ELSE 128 END
      AND masklen(last_address) = CASE family(last_address) WHEN 4 THEN 32 ELSE 128 END
      AND family(first_address) = family(last_address)
    ),
  CONSTRAINT subnet_reserved_range_order
    CHECK (first_address <= last_address),
  CONSTRAINT subnet_reserved_range_description_not_blank
    CHECK (description IS NULL OR length(trim(description)) > 0)
);

CREATE INDEX subnet_reserved_range_subnet_id_idx
  ON subnet_reserved_ranges (subnet_id);

-- +goose Down
DROP TABLE subnet_reserved_ranges;
DROP TABLE subnets;

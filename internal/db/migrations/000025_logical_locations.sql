-- +goose Up
CREATE TABLE logical_locations (
  id UUID PRIMARY KEY DEFAULT uuidv7(),

  code text,
  name text NOT NULL,
  status lifecycle_status NOT NULL DEFAULT 'active',
  is_default boolean NOT NULL DEFAULT false,

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT logical_location_code_shape
    CHECK (code IS NULL OR code ~ '^[a-z][a-z0-9_]*$'),
  CONSTRAINT logical_location_name_not_blank
    CHECK (length(trim(name)) > 0),
  CONSTRAINT logical_location_default_active
    CHECK (NOT is_default OR status = 'active')
);

CREATE UNIQUE INDEX logical_location_code_unique
  ON logical_locations (code);
CREATE UNIQUE INDEX logical_location_name_unique_ci
  ON logical_locations (lower(name));
CREATE UNIQUE INDEX logical_location_one_default
  ON logical_locations (is_default)
  WHERE is_default;

INSERT INTO logical_locations (code, name, is_default) VALUES
  ('storage',          'Storage',            true),
  ('unknown',          'Location unknown',   false),
  ('service',          'Service',            false),
  ('transit',          'In transit',         false),
  ('ready_to_install', 'Ready to install',   false),
  ('spare',            'Spare',              false);

ALTER TABLE device_placements
  ALTER COLUMN floor_id DROP NOT NULL,
  ADD COLUMN logical_location_id UUID
    CONSTRAINT device_placement_logical_location_fk
    REFERENCES logical_locations(id) ON DELETE RESTRICT,
  ADD CONSTRAINT device_placement_one_place
    CHECK (num_nonnulls(floor_id, logical_location_id) = 1),
  ADD CONSTRAINT device_placement_logical_without_spot
    CHECK (logical_location_id IS NULL OR (room_id IS NULL AND position IS NULL));

CREATE INDEX device_placement_logical_location_id_idx
  ON device_placements (logical_location_id);

-- +goose Down
DELETE FROM device_placements
WHERE logical_location_id IS NOT NULL;

ALTER TABLE device_placements
  DROP CONSTRAINT device_placement_logical_without_spot,
  DROP CONSTRAINT device_placement_one_place,
  DROP COLUMN logical_location_id,
  ALTER COLUMN floor_id SET NOT NULL;

DROP TABLE logical_locations;

-- +goose Up
CREATE TABLE vlans (
  id UUID PRIMARY KEY DEFAULT uuidv7(),

  number smallint NOT NULL,
  name text NOT NULL,
  description text,
  status lifecycle_status NOT NULL DEFAULT 'active',

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT vlan_number_range
    CHECK (number BETWEEN 1 AND 4094),
  CONSTRAINT vlan_name_not_blank
    CHECK (length(trim(name)) > 0),
  CONSTRAINT vlan_description_not_blank
    CHECK (description IS NULL OR length(trim(description)) > 0)
);

CREATE UNIQUE INDEX vlan_number_unique
  ON vlans (number);

CREATE INDEX vlan_status_idx
  ON vlans (status);

-- +goose Down
DROP TABLE vlans;

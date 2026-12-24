-- +goose Up

-- +goose StatementBegin
DO $$
DECLARE
  duplicates text;
BEGIN
  SELECT string_agg(d.inventory_number || ' (' || d.codes || ')', ', ' ORDER BY d.inventory_number)
  INTO duplicates
  FROM (
    SELECT min(inventory_number) AS inventory_number, string_agg(code, ', ' ORDER BY code) AS codes
    FROM devices
    WHERE inventory_number IS NOT NULL
    GROUP BY lower(inventory_number)
    HAVING count(*) > 1
  ) AS d;

  IF duplicates IS NOT NULL THEN
    RAISE EXCEPTION 'several devices share an inventory number, give each its own first: %', duplicates;
  END IF;
END;
$$;
-- +goose StatementEnd

CREATE TABLE inventory_counter (
  id boolean PRIMARY KEY DEFAULT true,
  next integer NOT NULL DEFAULT 1,

  CONSTRAINT inventory_counter_single_row CHECK (id),
  CONSTRAINT inventory_counter_next_positive CHECK (next >= 1)
);

INSERT INTO inventory_counter DEFAULT VALUES;

CREATE UNIQUE INDEX device_inventory_number_unique
  ON devices (lower(inventory_number));

-- +goose StatementBegin
CREATE FUNCTION inventory_number_format(prefix text, n integer) RETURNS text AS $$
  SELECT prefix || '-' || CASE
    WHEN n < 1000000 THEN lpad(n::text, 6, '0')
    ELSE n::text
  END;
$$ LANGUAGE sql IMMUTABLE STRICT;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION inventory_number_first_free(prefix text, start integer) RETURNS integer AS $$
DECLARE
  n integer := start;
BEGIN
  WHILE EXISTS (
    SELECT 1 FROM devices WHERE lower(inventory_number) = lower(inventory_number_format(prefix, n))
  ) LOOP
    n := n + 1;
  END LOOP;

  RETURN n;
END;
$$ LANGUAGE plpgsql VOLATILE STRICT;
-- +goose StatementEnd

-- +goose ENVSUB ON
SELECT set_config('nimap.inventory_prefix', '${SERVICE_INVENTORY_PREFIX:-INV}', true);
-- +goose ENVSUB OFF

-- +goose StatementBegin
DO $$
DECLARE
  prefix text := current_setting('nimap.inventory_prefix');
  device UUID;
  n integer := 1;
BEGIN
  FOR device IN
    SELECT id FROM devices WHERE inventory_number IS NULL ORDER BY created_at, id
  LOOP
    n := inventory_number_first_free(prefix, n);
    UPDATE devices SET inventory_number = inventory_number_format(prefix, n) WHERE id = device;
    n := n + 1;
  END LOOP;

  UPDATE inventory_counter SET next = n;
END;
$$;
-- +goose StatementEnd

ALTER TABLE devices
  ALTER COLUMN inventory_number SET NOT NULL;

-- +goose StatementBegin
CREATE FUNCTION refuse_inventory_number_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'the inventory number of a device cannot be changed';
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd

CREATE TRIGGER inventory_number_fixed BEFORE UPDATE ON devices
  FOR EACH ROW
  WHEN (OLD.inventory_number IS DISTINCT FROM NEW.inventory_number)
  EXECUTE FUNCTION refuse_inventory_number_change();

-- +goose Down
DROP TRIGGER inventory_number_fixed ON devices;
DROP FUNCTION refuse_inventory_number_change();

ALTER TABLE devices
  ALTER COLUMN inventory_number DROP NOT NULL;

DROP INDEX device_inventory_number_unique;
DROP FUNCTION inventory_number_first_free(text, integer);
DROP FUNCTION inventory_number_format(text, integer);
DROP TABLE inventory_counter;

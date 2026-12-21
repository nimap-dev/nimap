-- +goose Up
CREATE TYPE audit_action AS ENUM (
  'create',
  'update',
  'delete'
);

CREATE TABLE audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  changed_at timestamptz NOT NULL DEFAULT now(),
  request_id UUID,

  user_id UUID,
  user_name text,
  api_key_id UUID,
  api_key_name text,

  action audit_action NOT NULL,
  record_kind text NOT NULL,
  record_id UUID NOT NULL,
  record_label text,
  parent_kind text,
  parent_id UUID,

  before jsonb,
  after jsonb
);

CREATE INDEX audit_log_record_id_idx
  ON audit_log (record_id, id DESC);
CREATE INDEX audit_log_parent_id_idx
  ON audit_log (parent_id, id DESC)
  WHERE parent_id IS NOT NULL;
CREATE INDEX audit_log_request_id_idx
  ON audit_log (request_id)
  WHERE request_id IS NOT NULL;
CREATE INDEX audit_log_user_id_idx
  ON audit_log (user_id, id DESC)
  WHERE user_id IS NOT NULL;

-- +goose StatementBegin
CREATE FUNCTION audit_label(kind text, data jsonb) RETURNS text AS $$
  SELECT nullif(concat_ws(' ',
    CASE WHEN kind = 'devices' THEN data ->> 'code' END,
    data ->> 'number',
    data ->> 'prefix',
    data ->> 'name',
    data ->> 'title'
  ), '');
$$ LANGUAGE sql IMMUTABLE;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION audit_record_change() RETURNS trigger AS $$
DECLARE
  old_row jsonb;
  new_row jsonb;
  data jsonb;
  actor_id UUID := nullif(current_setting('nimap.user_id', true), '')::uuid;
  key_id UUID := nullif(current_setting('nimap.api_key_id', true), '')::uuid;
  owner_kind text;
  owner_id UUID;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    old_row := to_jsonb(OLD);
  END IF;
  IF TG_OP <> 'DELETE' THEN
    new_row := to_jsonb(NEW);
  END IF;

  IF TG_OP = 'UPDATE'
    AND old_row - 'updated_at' - 'code_next' = new_row - 'updated_at' - 'code_next' THEN
    RETURN NULL;
  END IF;

  data := coalesce(new_row, old_row);

  FOR i IN 1 .. TG_NARGS - 2 BY 2 LOOP
    IF data ->> TG_ARGV[i + 1] IS NOT NULL THEN
      owner_kind := TG_ARGV[i];
      owner_id := (data ->> TG_ARGV[i + 1])::uuid;
      EXIT;
    END IF;
  END LOOP;

  INSERT INTO audit_log (
    request_id, user_id, user_name, api_key_id, api_key_name,
    action, record_kind, record_id, record_label, parent_kind, parent_id,
    before, after
  ) VALUES (
    nullif(current_setting('nimap.request_id', true), '')::uuid,
    actor_id,
    (SELECT username FROM auth.users WHERE id = actor_id),
    key_id,
    (SELECT name FROM auth.api_keys WHERE id = key_id),
    CASE TG_OP
      WHEN 'INSERT' THEN 'create'
      WHEN 'UPDATE' THEN 'update'
      ELSE 'delete'
    END::audit_action,
    TG_TABLE_NAME,
    (data ->> TG_ARGV[0])::uuid,
    audit_label(TG_TABLE_NAME, data),
    owner_kind,
    owner_id,
    old_row,
    new_row
  );

  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION audit_labels(ids UUID[])
RETURNS TABLE (record_id UUID, record_kind text, record_label text, deleted boolean) AS $$
DECLARE
  audited record;
BEGIN
  FOR audited IN
    SELECT c.oid::regclass AS table_name, c.relname::text AS kind
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    WHERE t.tgname = 'audit'
      AND split_part(encode(t.tgargs, 'escape'), '\000', 1) = 'id'
  LOOP
    RETURN QUERY EXECUTE format(
      'SELECT id, %L::text, audit_label(%L, to_jsonb(t)), false FROM %s t WHERE id = ANY($1)',
      audited.kind, audited.kind, audited.table_name
    ) USING ids;
  END LOOP;

  RETURN QUERY
  SELECT DISTINCT ON (a.record_id) a.record_id, a.record_kind, a.record_label, true
  FROM audit_log a
  WHERE a.record_id = ANY(ids)
    AND a.action = 'delete'
    AND a.record_label IS NOT NULL
  ORDER BY a.record_id, a.id DESC;
END;
$$ LANGUAGE plpgsql STABLE;
-- +goose StatementEnd

CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON locations
  FOR EACH ROW EXECUTE FUNCTION audit_record_change('id');
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON buildings
  FOR EACH ROW EXECUTE FUNCTION audit_record_change('id');
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON floors
  FOR EACH ROW EXECUTE FUNCTION audit_record_change('id', 'buildings', 'building_id');
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON rooms
  FOR EACH ROW EXECUTE FUNCTION audit_record_change('id', 'floors', 'floor_id');
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON room_types
  FOR EACH ROW EXECUTE FUNCTION audit_record_change('id');
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON floor_plan_versions
  FOR EACH ROW EXECUTE FUNCTION audit_record_change('id', 'floors', 'floor_id');
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON devices
  FOR EACH ROW EXECUTE FUNCTION audit_record_change('id');
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON device_placements
  FOR EACH ROW EXECUTE FUNCTION audit_record_change('id', 'devices', 'device_id');
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON device_models
  FOR EACH ROW EXECUTE FUNCTION audit_record_change('id');
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON device_types
  FOR EACH ROW EXECUTE FUNCTION audit_record_change('id');
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON manufacturers
  FOR EACH ROW EXECUTE FUNCTION audit_record_change('id');
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON tags
  FOR EACH ROW EXECUTE FUNCTION audit_record_change('id');
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON device_tags
  FOR EACH ROW EXECUTE FUNCTION audit_record_change('tag_id', 'devices', 'device_id');
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON device_model_tags
  FOR EACH ROW EXECUTE FUNCTION audit_record_change('tag_id', 'device_models', 'device_model_id');
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON manufacturer_tags
  FOR EACH ROW EXECUTE FUNCTION audit_record_change('tag_id', 'manufacturers', 'manufacturer_id');
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON vlans
  FOR EACH ROW EXECUTE FUNCTION audit_record_change('id');
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON subnets
  FOR EACH ROW EXECUTE FUNCTION audit_record_change('id');
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON subnet_reserved_ranges
  FOR EACH ROW EXECUTE FUNCTION audit_record_change('id', 'subnets', 'subnet_id');
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON logical_locations
  FOR EACH ROW EXECUTE FUNCTION audit_record_change('id');
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON assets
  FOR EACH ROW EXECUTE FUNCTION audit_record_change('id');
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON asset_attachments
  FOR EACH ROW EXECUTE FUNCTION audit_record_change(
    'id',
    'locations', 'location_id',
    'buildings', 'building_id',
    'device_models', 'device_model_id',
    'floors', 'floor_id',
    'rooms', 'room_id'
  );

-- +goose Down
DROP TRIGGER audit ON asset_attachments;
DROP TRIGGER audit ON assets;
DROP TRIGGER audit ON logical_locations;
DROP TRIGGER audit ON subnet_reserved_ranges;
DROP TRIGGER audit ON subnets;
DROP TRIGGER audit ON vlans;
DROP TRIGGER audit ON manufacturer_tags;
DROP TRIGGER audit ON device_model_tags;
DROP TRIGGER audit ON device_tags;
DROP TRIGGER audit ON tags;
DROP TRIGGER audit ON manufacturers;
DROP TRIGGER audit ON device_types;
DROP TRIGGER audit ON device_models;
DROP TRIGGER audit ON device_placements;
DROP TRIGGER audit ON devices;
DROP TRIGGER audit ON floor_plan_versions;
DROP TRIGGER audit ON room_types;
DROP TRIGGER audit ON rooms;
DROP TRIGGER audit ON floors;
DROP TRIGGER audit ON buildings;
DROP TRIGGER audit ON locations;

DROP FUNCTION audit_record_change();
DROP FUNCTION audit_labels(UUID[]);
DROP FUNCTION audit_label(text, jsonb);
DROP TABLE audit_log;
DROP TYPE audit_action;

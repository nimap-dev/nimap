-- +goose Up
ALTER TABLE asset_attachments
  ADD COLUMN device_id UUID
    CONSTRAINT asset_attachment_device_fk
    REFERENCES devices(id) ON DELETE CASCADE,
  DROP CONSTRAINT asset_attachment_one_owner,
  ADD CONSTRAINT asset_attachment_one_owner CHECK (
    num_nonnulls(location_id, building_id, device_model_id, floor_id, room_id, device_id) = 1
  );

CREATE INDEX asset_attachment_device_id_idx
  ON asset_attachments (device_id, position)
  WHERE device_id IS NOT NULL;

CREATE UNIQUE INDEX asset_attachment_device_asset_unique
  ON asset_attachments (device_id, asset_id)
  WHERE device_id IS NOT NULL;

DROP TRIGGER audit ON asset_attachments;
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON asset_attachments
  FOR EACH ROW EXECUTE FUNCTION audit_record_change(
    'id',
    'locations', 'location_id',
    'buildings', 'building_id',
    'device_models', 'device_model_id',
    'floors', 'floor_id',
    'rooms', 'room_id',
    'devices', 'device_id'
  );

-- +goose Down
DELETE FROM asset_attachments
WHERE device_id IS NOT NULL;

DROP TRIGGER audit ON asset_attachments;
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON asset_attachments
  FOR EACH ROW EXECUTE FUNCTION audit_record_change(
    'id',
    'locations', 'location_id',
    'buildings', 'building_id',
    'device_models', 'device_model_id',
    'floors', 'floor_id',
    'rooms', 'room_id'
  );

ALTER TABLE asset_attachments
  DROP CONSTRAINT asset_attachment_one_owner,
  DROP COLUMN device_id,
  ADD CONSTRAINT asset_attachment_one_owner CHECK (
    num_nonnulls(location_id, building_id, device_model_id, floor_id, room_id) = 1
  );

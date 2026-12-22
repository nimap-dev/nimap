-- +goose Up
ALTER TABLE auth.api_keys
  ADD COLUMN read_only boolean NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE auth.api_keys
  DROP COLUMN read_only;

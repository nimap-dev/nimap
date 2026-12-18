-- +goose Up
CREATE EXTENSION IF NOT EXISTS unaccent;

-- +goose StatementBegin
CREATE FUNCTION search_text(value text) RETURNS text AS $$
  SELECT lower(public.unaccent('public.unaccent'::regdictionary, value));
$$ LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE;
-- +goose StatementEnd

-- +goose Down
DROP FUNCTION search_text(text);
DROP EXTENSION IF EXISTS unaccent;

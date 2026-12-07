-- +goose Up

ALTER TABLE floor_plan_versions
  ADD COLUMN drawing_layers text[],
  ADD COLUMN drawing_origin_x double precision,
  ADD COLUMN drawing_origin_y double precision,
  ADD COLUMN drawing_units_per_pixel double precision,
  ADD COLUMN drawing_metres_per_unit double precision,
  ADD CONSTRAINT floor_plan_version_drawing_complete
    CHECK (
      (drawing_layers IS NULL
        AND drawing_origin_x IS NULL
        AND drawing_origin_y IS NULL
        AND drawing_units_per_pixel IS NULL
        AND drawing_metres_per_unit IS NULL)
      OR (drawing_layers IS NOT NULL
        AND drawing_origin_x IS NOT NULL
        AND drawing_origin_y IS NOT NULL
        AND drawing_units_per_pixel > 0
        AND drawing_metres_per_unit > 0)
    );

-- +goose Down

ALTER TABLE floor_plan_versions
  DROP CONSTRAINT IF EXISTS floor_plan_version_drawing_complete,
  DROP COLUMN IF EXISTS drawing_metres_per_unit,
  DROP COLUMN IF EXISTS drawing_units_per_pixel,
  DROP COLUMN IF EXISTS drawing_origin_y,
  DROP COLUMN IF EXISTS drawing_origin_x,
  DROP COLUMN IF EXISTS drawing_layers;

-- mapbox-geocoding: initial schema
-- Schema name: k9o_<proj_id>_ext_mapbox_geocoding

CREATE TABLE IF NOT EXISTS mapbox_token_grants (
  cache_key   TEXT        NOT NULL PRIMARY KEY,
  result      JSONB       NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL
);

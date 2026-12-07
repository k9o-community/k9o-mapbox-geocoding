-- mapbox-geocoding: rollback 002, recreate the table exactly as 001_init.up.sql creates it.
CREATE TABLE IF NOT EXISTS mapbox_token_grants (
  cache_key   TEXT        NOT NULL PRIMARY KEY,
  result      JSONB       NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL
);

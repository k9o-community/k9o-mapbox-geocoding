-- mapbox-geocoding: drop the orphaned token-grants table.
-- Its result column was built to cache the minting call's response and can hold a token value; nothing writes it any more.
DROP TABLE IF EXISTS mapbox_token_grants;

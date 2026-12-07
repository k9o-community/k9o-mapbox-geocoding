# Illustrative: shows the shape of the call. Replace the placeholders for your project.
# Forward geocode one address. Reads the access token from K9O_OPERATOR_TOKEN.
curl -i -X POST "<gateway-url>/@<project-slug>/extensions/mapbox-geocoding/api/mapbox-geocoding/geocode/forward" \
  -H "Authorization: Bearer $K9O_OPERATOR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
  "search": "<address>",
  "country": "<country-code>",
  "types": [
    "address"
  ]
}'

# Status 200: The body is the Mapbox response object, unchanged.
# Code MAPBOX_GEOCODING_CREDENTIAL_BROKER_UNAVAILABLE: The platform's authenticated send did not complete. Check the binding of mapbox-api, then retry.
# Code MAPBOX_GEOCODING_NO_RESULT: Mapbox returned no candidate for this address.

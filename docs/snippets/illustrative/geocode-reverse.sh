# Illustrative: shows the shape of the call. Replace the placeholders for your project.
# Reverse geocode one longitude and latitude. Reads the access token from K9O_OPERATOR_TOKEN.
# Mapbox order: longitude first. lng is -180 to 180, lat is -90 to 90.
curl -i -X POST "<gateway-url>/@<project-slug>/extensions/mapbox-geocoding/api/mapbox-geocoding/geocode/reverse" \
  -H "Authorization: Bearer $K9O_OPERATOR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
  "lng": <longitude>,
  "lat": <latitude>
}'

# Code MAPBOX_GEOCODING_NO_RESULT: Mapbox returned no address for this point.

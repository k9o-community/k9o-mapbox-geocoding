# Illustrative: shows the shape of the call. Replace the placeholders for your project.
# Compute a route through two or more points. Reads the access token from K9O_OPERATOR_TOKEN.
# Each coordinate is [longitude, latitude]. At least two are required.
curl -i -X POST "<gateway-url>/@<project-slug>/extensions/mapbox-geocoding/api/mapbox-geocoding/directions/compute" \
  -H "Authorization: Bearer $K9O_OPERATOR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
  "profile": "driving-traffic",
  "coordinates": [
    [
      <origin-longitude>,
      <origin-latitude>
    ],
    [
      <destination-longitude>,
      <destination-latitude>
    ]
  ]
}'

# Code MAPBOX_GEOCODING_ROUTE_NOT_FOUND: No route for these coordinates and this profile.
# Code MAPBOX_GEOCODING_API_RATE_LIMITED: Mapbox rate limit; retry after a pause.

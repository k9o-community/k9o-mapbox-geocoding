# Mapbox Geocoding usage guide

Tasks in the order you do them. For orientation, see the [README](README.md); for every field and error, see the [API reference](api-reference.md). Placeholders are listed in the README.

For: integrators and operators.

## Contents

1. [Prepare the project](#1-prepare-the-project)
2. [Geocode an address](#2-geocode-an-address)
3. [Reverse geocode a point](#3-reverse-geocode-a-point)
4. [Compute a route](#4-compute-a-route)
5. [Check the audit events](#5-check-the-audit-events)
6. [Stop it and remove its data](#6-stop-it-and-remove-its-data)
7. [Follow the data end to end](#7-follow-the-data-end-to-end)

## 1. Prepare the project

**Goal**: Have the extension installed and the route URL and token ready for the calls in the next tasks.

**Before you start**: You can install an extension in the project. No snippet belongs to this task.

1. Install the extension in the project and consent to the permissions in the [README](README.md#4-install-and-configure). Bind a Mapbox access token to the role `mapbox-api` for the host `api.mapbox.com`.
2. Take a token the gateway accepts for the extension's runtime API and put it in the environment as `K9O_OPERATOR_TOKEN`.
3. Build the route URL: `<gateway-url>/@<project-slug>/extensions/mapbox-geocoding/api/mapbox-geocoding<path>`, with the path of the route, such as `/geocode/forward`.
4. Do not send the Mapbox token to the extension. `POST /hooks/enable` and `POST /hooks/configure` always return `503 MAPBOX_GEOCODING_CREDENTIAL_BROKER_UNAVAILABLE`.

**Check**: The extension is listed as installed, and `mapbox-api` is bound.

**When it goes wrong**:

- A route returns a gateway error before the extension runs: the token is not one the gateway accepts for this project. Use another token.
- `503 MAPBOX_GEOCODING_CREDENTIAL_BROKER_UNAVAILABLE` from `/hooks/enable`: expected. Skip the call.

**Next**: geocode an address (task 2).

## 2. Geocode an address

**Goal**: Send an address and see what the route returns.

**Before you start**: Task 1 is done. Every valid call goes to Mapbox; nothing is cached.

1. Send the request. `search` is required. `country` is lower-case ISO codes separated by commas. `types` is an array of lower-case feature types. The extension trims `search`, removes control characters and cuts it at 256 characters.

`snippets/illustrative/geocode-forward.sh`

Illustrative: shows the shape of the call. Replace the placeholders for your project.

```sh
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
```

**Check**: On a 200, the body is the Mapbox response object, unchanged. When the platform's authenticated send does not complete, the status is `503` and the body carries `MAPBOX_GEOCODING_CREDENTIAL_BROKER_UNAVAILABLE`.

**When it goes wrong**:

- `400` with `error` `search is required.`: `search` is empty or not a string.
- The country filter has no effect: `country` held upper-case letters, which are dropped. Send lower case.
- `404 MAPBOX_GEOCODING_NO_RESULT`: Mapbox answered with an empty `features` array.

**Next**: reverse geocode a point (task 3).

## 3. Reverse geocode a point

**Goal**: Send a longitude and latitude and see what the route returns.

**Before you start**: Task 1 is done. The send rules of task 2 apply.

1. Send `lng` and `lat` as numbers, longitude first. The extension checks the ranges (-180 to 180 and -90 to 90) and sends the request.

`snippets/illustrative/geocode-reverse.sh`

Illustrative: shows the shape of the call. Replace the placeholders for your project.

```sh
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
```

**Check**: On a 200, the body is the Mapbox response object, unchanged.

**When it goes wrong**:

- `400` with `error` `lng and lat are required numbers.`: a value is missing or is a string.
- An error whose message starts `mapbox-geocoding: lat` or `mapbox-geocoding: lng`: the value is outside its range. Swap the order if you sent latitude first.

**Next**: compute a route (task 4).

## 4. Compute a route

**Goal**: Request a route through two or more points.

**Before you start**: Task 1 is done. The send rules of task 2 apply.

1. Send `coordinates` as an array of `[lng, lat]` pairs, at least 2. `profile` is `driving-traffic` (the default), `walking` or `cycling`. The extension asks Mapbox for `geometries=geojson`.

`snippets/illustrative/compute-directions.sh`

Illustrative: shows the shape of the call. Replace the placeholders for your project.

```sh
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
```

**Check**: On a 200, the body is the Mapbox response object, unchanged.

**When it goes wrong**:

- `400` with `error` `At least 2 coordinates required.`: send 2 or more pairs.
- An error whose message starts `mapbox-geocoding: unknown directions profile`: the profile is not one of the three.
- A 200 whose `routes` array is empty: the extension returns it as a success. Check `routes` before you use the body.

**Next**: check the audit events (task 5).

## 5. Check the audit events

**Goal**: See which audit events the extension wrote.

**Before you start**: You can read the project's audit events.

1. Look for `extension.mapbox-geocoding.install.removed` (one per `/hooks/purge` call).
2. Expect no `extension.mapbox-geocoding.geocode.completed`: it is written only when `audit_api_calls_enabled` is true, and the extension never reads that setting from the install.

**Check**: The events match the calls you made. The payloads are in the [API reference](api-reference.md#6-events-the-extension-writes).

**Next**: stop it and remove its data (task 8).

## 6. Stop it and remove its data

**Goal**: Remove the extension and its data.

**Before you start**: You can uninstall extensions in the project.

1. Call `POST /hooks/purge` if you want the removal audit event. It writes `extension.mapbox-geocoding.install.removed` and returns `{ "ok": true }`.
2. Uninstall the extension. It holds no table.

**Check**: The extension is gone from the project's extension list. The Mapbox token stays in the binding of `mapbox-api` until you remove it.

**Next**: none.

## 7. Follow the data end to end

**Goal**: Know what arrives, what is stored and what leaves.

1. A caller posts JSON to a route. The gateway admits the call with its own rule for the runtime API and hands it to the function `bff`.
2. The extension validates the input. A failure returns `400`, or a plain error for a value that is out of range, and nothing is sent.
3. The extension builds a request with no credential and hands it to the platform's authenticated send under the role `mapbox-api`. The platform adds the token and sends it to `api.mapbox.com`.
4. The Mapbox response is returned to the caller. The extension stores nothing.
5. When the send does not complete, the extension returns `503 MAPBOX_GEOCODING_CREDENTIAL_BROKER_UNAVAILABLE`.

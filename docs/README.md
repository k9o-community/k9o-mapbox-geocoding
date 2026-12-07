# Mapbox Geocoding

Mapbox Geocoding serves routes that forward-geocode an address, reverse-geocode a coordinate pair and compute directions through the Mapbox API. The extension builds each request and hands it to the platform's authenticated send under the role `mapbox-api`; it never holds the Mapbox access token.

## Contents

1. [Quick start](#1-quick-start)
2. [What it does and does not do](#2-what-it-does-and-does-not-do)
3. [Requirements](#3-requirements)
4. [Install and configure](#4-install-and-configure)
5. [Troubleshooting](#5-troubleshooting)
6. [What it stores and where it sends data](#6-what-it-stores-and-where-it-sends-data)
7. [Limits](#7-limits)
8. [Placeholders](#8-placeholders)
9. [Where to go next](#9-where-to-go-next)

## 1. Quick start

Before you start, you need the extension installed, a Mapbox access token bound to the role `mapbox-api` and a token the gateway accepts for its routes. There is no SDK method for these routes; call them over HTTP.

Illustrative: shows the shape of the call. Replace the placeholders for your project.

```sh
curl -i -X POST "<gateway-url>/@<project-slug>/extensions/mapbox-geocoding/api/mapbox-geocoding/geocode/forward" \
  -H "Authorization: Bearer $K9O_OPERATOR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
  "search": "<search-text>"
}'
```

The longer example is [geocode-forward.sh](snippets/illustrative/geocode-forward.sh).

## 2. What it does and does not do

Mapbox Geocoding:

- Serves `POST /geocode/forward`, `POST /geocode/reverse` and `POST /directions/compute`. Each validates its input.
- Builds a `GET` request (`/geocoding/v5/mapbox.places/...`, `/directions/v5/mapbox/...`) and hands it to the platform's authenticated send under the role `mapbox-api`.
- Returns the Mapbox response object unchanged.
- Serves `POST /hooks/purge`, which writes one audit event and returns `{ "ok": true }`.

Mapbox Geocoding does not:

- Hold a Mapbox access token or any other credential. `POST /hooks/enable` and `POST /hooks/configure` always return `503 MAPBOX_GEOCODING_CREDENTIAL_BROKER_UNAVAILABLE`.
- Complete a call when the platform's authenticated send does not complete. The call returns `503 MAPBOX_GEOCODING_CREDENTIAL_BROKER_UNAVAILABLE`.
- Cache or store any result.
- Mint temporary Mapbox tokens.
- Offer Map Matching, Tilequery, static map images or a bulk geocoding route. No route, function or schedule exposes any of them.
- Read settings from the install or from a request. The defaults in section 4 always apply, and a value in a request body changes nothing.
- Write the `extension.mapbox-geocoding.geocode.completed` audit event. It is off by default and nothing turns it on.
- Return a route-not-found error for a Mapbox answer that has `routes: []`. See section 5.
- Show a Console page. It declares no Console surface.
- Accept a country code in upper case. Characters outside `a-z` and `,` are dropped from `country`.

### Routes

The routes are served at `<gateway-url>/@<project-slug>/extensions/mapbox-geocoding/api/mapbox-geocoding<path>`. Every route is a `POST` that takes a JSON body.

| Route | What it does | Result |
|---|---|---|
| `/geocode/forward` | Address to Mapbox candidates | 200, or an error in section 5 |
| `/geocode/reverse` | Longitude and latitude to Mapbox candidates | 200, or an error in section 5 |
| `/directions/compute` | Route through 2 or more points | 200, or an error in section 5 |
| `/hooks/purge` | Writes the removal audit event | 200 |
| `/hooks/enable` | Always refuses | 503 |
| `/hooks/configure` | Always refuses | 503 |

The full request and response of each route is in the [API reference](api-reference.md).

## 3. Requirements

- A project with the extension installed and consent given for the permission in section 4.
- A token the gateway accepts for the extension's runtime API in the project.
- A Mapbox access token bound by the operator to the role `mapbox-api` (issuer `mapbox-geocoding`, shape `bearer`, host `api.mapbox.com`).

The code does not state which role a route needs; the gateway applies its own rule for the runtime API.

## 4. Install and configure

Permissions the install asks you to consent to:

| Permission | Why |
|---|---|
| Authenticated send for the role `mapbox-api` (`egress.authenticated_send`) | Every Mapbox request is sent through the platform under this role. |

Runtime surface, declared in the manifest:

| Field | Value |
|---|---|
| Function | `bff` (runtime `bun`, tier `sandbox`, entry point `src/background.ts`) |
| Console surface | none |
| Hooks | none |

Settings. The extension reads no install setting, so the default below is the value in force.

| Name | Type | Default | Effect of the default |
|---|---|---|---|
| `audit_api_calls_enabled` | boolean | `false` | No `extension.mapbox-geocoding.geocode.completed` event is written. |
| `enable_bulk_geocoding` | boolean | `true` | No route reads it; there is no bulk route. |

## 5. Troubleshooting

| You see | Cause | Fix |
|---|---|---|
| `503 MAPBOX_GEOCODING_CREDENTIAL_BROKER_UNAVAILABLE` from a geocode or directions route | The platform's authenticated send did not complete. No Mapbox response was received. | Check the binding of the role `mapbox-api`, then retry. |
| `503 MAPBOX_GEOCODING_CREDENTIAL_BROKER_UNAVAILABLE` from `/hooks/enable` or `/hooks/configure` | The routes always refuse. | Do not call them. The extension takes no token at install. |
| `400` with `error` `search is required.` | `search` is missing, is not a string, or is empty after trimming. | Send a non-empty `search`. |
| `400` with `error` `lng and lat are required numbers.` | `lng` or `lat` is missing or is not a number. | Send both as numbers. |
| `400` with `error` `At least 2 coordinates required.` | `coordinates` is missing, is not an array, or has fewer than 2 entries. | Send 2 or more `[lng, lat]` pairs. |
| An error with no `MAPBOX_GEOCODING_` code and a message that starts `mapbox-geocoding:` | A value failed validation (profile or coordinate). The extension raises a plain error; the status is the gateway's. | Fix the value from the limits in section 7. |
| A country filter has no effect | `country` was sent in upper case. Upper-case letters are dropped, and an empty result removes the filter. | Send lower-case codes, such as `gb,fr`. |
| `MAPBOX_GEOCODING_ROUTE_NOT_FOUND` never appears for a point pair with no route | The error is raised only when the Mapbox response has a `features` array that is empty. A directions response has `routes`, not `features`. | Check `routes` in the response body before you use it. |
| `extension.mapbox-geocoding.geocode.completed` events are missing | The event is off and nothing turns it on. | None. |
| `403 MAPBOX_GEOCODING_TOKEN_INVALID` | Mapbox answered with a non-success status other than 429. | Check the bound token and its scopes. |
| `429 MAPBOX_GEOCODING_API_RATE_LIMITED` | Mapbox answered 429. | Retry after a pause. |
| `404 MAPBOX_GEOCODING_NO_RESULT` | Geocoding returned no candidates. | Send different input. |

## 6. What it stores and where it sends data

The extension stores nothing: its manifest declares no table, and the migrations leave none.

Where it sends data: each request goes through the platform's authenticated send to `api.mapbox.com` under the role `mapbox-api`. The path carries the search text, country and types, or the coordinates and profile.

Audit events the extension writes are listed in the [API reference](api-reference.md#6-events-the-extension-writes).

## 7. Limits

| Limit | Value |
|---|---|
| Search text | 256 characters, longer values are cut; control characters are removed |
| `country` | 32 characters after cleaning, `a-z` and `,` only |
| Each `types` entry | 32 characters after cleaning, `a-z` and `_` only |
| Longitude, latitude | -180 to 180, -90 to 90 |
| Directions points | 2 or more; the extension sets no upper bound |
| Directions profiles | `driving-traffic`, `walking`, `cycling` |

The extension sets no rate limit, payload cap or page size of its own. Mapbox's own limits apply to calls that reach Mapbox; the extension does not state them.

## 8. Placeholders

| Placeholder | Meaning |
|---|---|
| `<gateway-url>` | The base URL of the project's gateway. |
| `<project-slug>` | The project's slug. |
| `<operator-token>` | A token the gateway accepts for the extension's routes, read from the environment (`K9O_OPERATOR_TOKEN`). |
| `<project-id>` | The project's id. |
| `<address>` | The address text to geocode. |
| `<country-code>` | One or more lower-case ISO country codes, comma separated. |
| `<longitude>`, `<latitude>` | A point, longitude first. |
| `<destination-latitude>` | Destination latitude in decimal degrees. |
| `<destination-longitude>` | Destination longitude in decimal degrees. |
| `<origin-latitude>` | Origin latitude in decimal degrees. |
| `<origin-longitude>` | Origin longitude in decimal degrees. |
| `<path>` | A route path from section 2. |
| `<search-text>` | The address text to geocode. |

## 9. Where to go next

- [Usage guide](usage-guide.md): geocode, reverse geocode and route.
- [API reference](api-reference.md): routes, settings, events and errors.

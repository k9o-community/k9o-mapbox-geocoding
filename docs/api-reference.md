# Mapbox Geocoding API reference

Every function, route, setting, event and error of Mapbox Geocoding. For orientation, see the [README](README.md).

URL of every route: `<gateway-url>/@<project-slug>/extensions/mapbox-geocoding/api/mapbox-geocoding<path>`. Every route is a `POST` that takes a JSON body and `Authorization: Bearer <operator-token>`.

## Contents

1. [Functions](#1-functions)
2. [Routes and webhooks](#2-routes-and-webhooks)
3. [Tables](#3-tables)
4. [Schedules](#4-schedules)
5. [Settings](#5-settings)
6. [Events the extension writes](#6-events-the-extension-writes)
7. [Errors](#7-errors)

## 1. Functions

The extension runs one sandbox function, `bff` (runtime `bun`, tier `sandbox`, entry point `src/background.ts`). It serves every route below. It has no schedule, no event subscription and no webhook ingress. The manifest declares no hooks.

## 2. Routes and webhooks

The extension declares no webhook. The geocode and directions routes send through the platform's authenticated send under the role `mapbox-api`, to `api.mapbox.com`. When the send does not complete, the route returns `503 MAPBOX_GEOCODING_CREDENTIAL_BROKER_UNAVAILABLE`. Every request has the header `Accept: application/json` and no credential; the platform adds the token. Nothing is cached.

### `POST /geocode/forward`

Geocodes an address.

| | |
|---|---|
| Called by | any caller the gateway admits to the runtime API |
| Needs | a token the gateway accepts for the project of the URL; the extension names no role |
| Idempotent | yes: it writes nothing |
| Limits | search 256 characters; no rate limit in the extension |

**Input**

| Field | Type | Required | Default | Notes |
|---|---|---|---|---|
| `search` | string | yes | | Trimmed, control characters (`\x00` to `\x1F`, `\x7F`) removed, cut at 256 characters. Empty after that is a 400. |
| `country` | string | no | none | Characters outside `a-z` and `,` are dropped, then cut at 32 characters. An empty result sends no filter. |
| `types` | array of string | no | none | Each entry has characters outside `a-z` and `_` dropped and is cut at 32 characters; the entries are joined with `,`. |

Fields of another type are ignored. The request: `GET /geocoding/v5/mapbox.places/<search, URL-encoded>.json`, with the query `country` and `types` when present.

**Output**

| Field | Type | Notes |
|---|---|---|
| (the object) | object | The Mapbox response object, parsed and returned unchanged. |

**Errors**

| Code | Status | When | What to do |
|---|---|---|---|
| none (`error`: `search is required.`) | 400 | `search` is missing, not a string, or empty after cleaning. | Send a `search`. |
| `MAPBOX_GEOCODING_CREDENTIAL_BROKER_UNAVAILABLE` | 503 | The platform's authenticated send did not complete. | Check the binding of `mapbox-api`, then retry. |
| `MAPBOX_GEOCODING_TOKEN_INVALID` | 403 | Mapbox returned 401 or 403, or any status outside 200 to 299 other than 429. | Check the token bound to `mapbox-api`. |
| `MAPBOX_GEOCODING_API_RATE_LIMITED` | 429 | Mapbox returned 429. | Retry after a pause. |
| `MAPBOX_GEOCODING_NO_RESULT` | 404 | The response has a `features` array that is empty. | None; Mapbox has no candidate. |

A response body that is not JSON raises a plain error; the extension gives it no code.

**Example**: `snippets/illustrative/geocode-forward.sh`

### `POST /geocode/reverse`

Reverse geocodes a longitude and latitude, sent the same way as `/geocode/forward`.

| | |
|---|---|
| Called by | any caller the gateway admits to the runtime API |
| Needs | a token the gateway accepts for the project of the URL; the extension names no role |
| Idempotent | yes: it writes nothing |
| Limits | longitude -180 to 180, latitude -90 to 90 |

**Input**

| Field | Type | Required | Default | Notes |
|---|---|---|---|---|
| `lng` | number | yes | | -180 to 180. |
| `lat` | number | yes | | -90 to 90. |

The request: `GET /geocoding/v5/mapbox.places/<lng>%2C<lat>.json`, with no query.

**Output**: as for `/geocode/forward`.

**Errors**

| Code | Status | When | What to do |
|---|---|---|---|
| none (`error`: `lng and lat are required numbers.`) | 400 | `lng` or `lat` is missing or is not a number. | Send both. |
| none (message starts `mapbox-geocoding: lat` or `mapbox-geocoding: lng`) | gateway's | A value is outside its range. A plain error. | Correct the value. |

The codes `MAPBOX_GEOCODING_CREDENTIAL_BROKER_UNAVAILABLE`, `MAPBOX_GEOCODING_TOKEN_INVALID`, `MAPBOX_GEOCODING_API_RATE_LIMITED` and `MAPBOX_GEOCODING_NO_RESULT` apply as for `/geocode/forward`.

**Example**: `snippets/illustrative/geocode-reverse.sh`

### `POST /directions/compute`

Computes a route through 2 or more points, sent the same way.

| | |
|---|---|
| Called by | any caller the gateway admits to the runtime API |
| Needs | a token the gateway accepts for the project of the URL; the extension names no role |
| Idempotent | yes: it writes nothing |
| Limits | 2 or more points; the extension sets no upper bound |

**Input**

| Field | Type | Required | Default | Notes |
|---|---|---|---|---|
| `coordinates` | array of `[lng, lat]` | yes | | 2 or more pairs of numbers, each in range as for `/geocode/reverse`. |
| `profile` | string | no | `driving-traffic` | One of `driving-traffic`, `walking`, `cycling`. A non-string value gives the default. |

The profile is checked before the count of coordinates. The request: `GET /directions/v5/mapbox/<profile>/<lng,lat;lng,lat...>?geometries=geojson`.

**Output**: as for `/geocode/forward`.

**Errors**

| Code | Status | When | What to do |
|---|---|---|---|
| none (`error`: `At least 2 coordinates required.`) | 400 | `coordinates` is missing, not an array, or has fewer than 2 entries. | Send 2 or more pairs. |
| none (message starts `mapbox-geocoding: unknown directions profile`, `coordinate at index`, `lat` or `lng`) | gateway's | The profile is unknown, a pair is not `[number, number]`, or a value is out of range. A plain error. | Correct the value. |
| `MAPBOX_GEOCODING_ROUTE_NOT_FOUND` | 404 | The response has a `features` array that is empty. | None. |

The codes `MAPBOX_GEOCODING_CREDENTIAL_BROKER_UNAVAILABLE`, `MAPBOX_GEOCODING_TOKEN_INVALID` and `MAPBOX_GEOCODING_API_RATE_LIMITED` apply as for `/geocode/forward`. A directions response carries `routes`, not `features`, so a response with `routes: []` is returned as a 200.

**Example**: `snippets/illustrative/compute-directions.sh`

### `POST /hooks/purge`

Writes the removal audit event. It deletes nothing.

| | |
|---|---|
| Called by | any caller the gateway admits to the runtime API |
| Needs | a token the gateway accepts for the project of the URL |
| Idempotent | no: every call writes one event |
| Limits | none |

**Input**: none read.

**Output**

| Field | Type | Notes |
|---|---|---|
| `ok` | boolean | `true`. |

**Errors**: none raised by the extension.

**Example**: `snippets/illustrative/purge-install.sh`

### `POST /hooks/enable` and `POST /hooks/configure`

Always refuse. The extension holds no credential, so there is nothing to enable or configure.

**Input**: none read. **Output**: none.

**Errors**

| Code | Status | When | What to do |
|---|---|---|---|
| `MAPBOX_GEOCODING_CREDENTIAL_BROKER_UNAVAILABLE` | 503 | Every call. | Do not call them. |

## 3. Tables

None. The manifest declares no table. Migration `001_init` creates `mapbox_token_grants` and `002_drop_token_grants` drops it.

## 4. Schedules

None.

## 5. Settings

The platform offers an extension no install-settings reader, so the extension applies the defaults below, and a value in a request body changes nothing. No install can change them.

| Name | Type | Default | Range | Takes effect | Who changes it |
|---|---|---|---|---|---|
| `audit_api_calls_enabled` | boolean | `false` | `true`, `false` | The default is in force; no value is read. | nobody |
| `enable_bulk_geocoding` | boolean | `true` | `true`, `false` | The default is in force; no route reads it. | nobody |

The manifest declares `audit_api_calls_enabled` and `enable_bulk_geocoding` as feature flags, scope `project`.

## 6. Events the extension writes

| Event | When | Payload |
|---|---|---|
| `extension.mapbox-geocoding.geocode.completed` | After a successful forward, reverse or directions send, when `audit_api_calls_enabled` is true. The setting is `false`, so the event is not written. | `{ "op": "forward" }`, `"reverse"` or `"directions"` |
| `extension.mapbox-geocoding.install.removed` | `POST /hooks/purge`, every call. | `{}` |

## 7. Errors

The extension raises the codes below with the status shown. The platform raises its own errors (for example `K9O_VALIDATION_ERROR`, `K9O_UNAUTHORIZED`, `K9O_FORBIDDEN`, `K9O_BFF_INTERNAL_ERROR`); the extension does not redeclare them.

| Code | Status | Where | Retry can succeed |
|---|---|---|---|
| `MAPBOX_GEOCODING_TOKEN_INVALID` | 403 | geocode, directions: Mapbox returned 401 or 403, or a status outside 200 to 299 other than 429 | after the token is fixed |
| `MAPBOX_GEOCODING_NO_RESULT` | 404 | forward and reverse: an empty `features` array | no |
| `MAPBOX_GEOCODING_ROUTE_NOT_FOUND` | 404 | directions: an empty `features` array | no |
| `MAPBOX_GEOCODING_API_RATE_LIMITED` | 429 | geocode, directions: Mapbox returned 429 | yes |
| `MAPBOX_GEOCODING_CREDENTIAL_BROKER_UNAVAILABLE` | 503 | geocode and directions when the send does not complete; `/hooks/enable` and `/hooks/configure` always | for geocode and directions, after the binding is corrected |

An error carries no `reason` field. The 400 answers for missing input carry `{ "error": <message> }` and no code. A value that fails validation (profile, coordinate) and a Mapbox body that is not JSON raise a plain error; the status and body for it are the gateway's. The error body shape on the wire is the gateway's; the snippets read `code`, `error` and `message` from it.

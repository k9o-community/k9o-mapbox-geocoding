/**
 * k9o-mapbox-geocoding: outbound Mapbox REST operations behind the credential
 * seam.
 *
 * No code in this file reads, stores, decrypts or forwards a vendor
 * credential. Every request is handed to an injected `AuthenticatedSender`
 * which mirrors the platform oracle verb `authenticated_send(role, request)`:
 * the extension builds the canonical request (method, path-relative url,
 * non-secret headers, body); the platform attaches the credential inside its
 * own boundary, sends the request to the destination the install's descriptor
 * binds (never one the extension names), and returns only the downstream
 * response.
 *
 * That verb is not extension-callable yet, so the production default
 * (`refusingSender`) refuses every call with
 * MAPBOX_GEOCODING_CREDENTIAL_BROKER_UNAVAILABLE. It performs no network I/O.
 *
 * Operations: geocodeForward (GET), geocodeReverse (GET), computeDirections
 * (GET). No operation mints or returns a token: the extension never receives a usable credential.
 *
 * NOTE on the request urls: no operation carries the `access_token` query
 * parameter or a credential header. The platform places the token as the
 * `access_token` query parameter on the URL that goes out (see manifest.ts).
 */

import { MapboxExtensionError, MAPBOX_ERROR_CODE } from "./errors.ts";
import {
  sanitiseSearchQuery,
  validateCoord,
  validateDirectionsProfile,
} from "./validate.ts";

// ---------------------------------------------------------------------------
// Seam
// ---------------------------------------------------------------------------

/** Credential role the operator binds for Mapbox calls (issuer `mapbox-geocoding`, shape bearer; the platform places the token as the `access_token` query parameter). */
export const MAPBOX_API_ROLE = "mapbox-api";

export type SenderRequest = {
  method: string;
  /**
   * Path-relative request target (e.g. `/geocoding/v5/mapbox.places/x.json`).
   * The destination host is bound by the install; a sender must ignore any host.
   */
  url: string;
  headers?: Record<string, string>;
  body?: string;
};

export type SenderResponse = {
  status: number;
  headers: Record<string, string>;
  body: string;
};

/** Mirrors the oracle verb `authenticated_send(role, request)`. */
export interface AuthenticatedSender {
  send(role: string, request: SenderRequest): Promise<SenderResponse>;
}

/** Production default: refuses until the platform verb exists. */
export const refusingSender: AuthenticatedSender = {
  async send(): Promise<SenderResponse> {
    throw new MapboxExtensionError(
      MAPBOX_ERROR_CODE.CREDENTIAL_BROKER_UNAVAILABLE,
      "Mapbox calls require the platform's authenticated-send verb, which is not available yet. " +
        "No request was made.",
    );
  },
};

// ---------------------------------------------------------------------------
// Request helper with centralised error mapping
// ---------------------------------------------------------------------------

export async function callMapbox(
  sender: AuthenticatedSender,
  method: string,
  path: string,
  opts: { requireFeatures?: boolean; tokenMessage: string },
): Promise<Record<string, unknown>> {
  // GET only: any other method is refused before anything is sent.
  if (method !== "GET") {
    throw new Error(`mapbox-geocoding: callMapbox is GET-only; refused method "${String(method)}".`);
  }
  const request: SenderRequest = { method, url: path, headers: { Accept: "application/json" } };

  const res = await sender.send(MAPBOX_API_ROLE, request);

  if (res.status === 401 || res.status === 403) {
    throw new MapboxExtensionError(MAPBOX_ERROR_CODE.TOKEN_INVALID, opts.tokenMessage);
  }
  if (res.status === 429) {
    throw new MapboxExtensionError(MAPBOX_ERROR_CODE.API_RATE_LIMITED, "Mapbox API rate limit hit.");
  }
  if (res.status < 200 || res.status >= 300) {
    throw new MapboxExtensionError(MAPBOX_ERROR_CODE.TOKEN_INVALID, `Mapbox API HTTP ${res.status}`);
  }

  const body = JSON.parse(res.body) as Record<string, unknown>;
  if (opts.requireFeatures) {
    const features = body["features"] as unknown[] | undefined;
    if (features !== undefined && features.length === 0) {
      throw new MapboxExtensionError(MAPBOX_ERROR_CODE.NO_RESULT, "Geocode returned no candidates.");
    }
  }
  return body;
}

const GET_TOKEN_MESSAGE = "Mapbox access token invalid or lacks required scope.";

// ---------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------

export type ForwardGeocodeOptions = {
  search: string;
  /** Comma-separated ISO country codes; characters outside [a-z,] are dropped. */
  country?: string;
  /** Feature types; characters outside [a-z_] are dropped from each. */
  types?: string[];
};

export function cleanCountry(country: string | undefined): string | undefined {
  if (typeof country !== "string") return undefined;
  return country.replace(/[^a-z,]/g, "").slice(0, 32) || undefined;
}

export function cleanTypes(types: string[] | undefined): string | undefined {
  if (!Array.isArray(types)) return undefined;
  return types.map((t) => String(t).replace(/[^a-z_]/g, "").slice(0, 32)).join(",");
}

/** Forward geocode: GET /geocoding/v5/mapbox.places/{search}.json */
export async function geocodeForward(
  opts: ForwardGeocodeOptions,
  sender: AuthenticatedSender = refusingSender,
): Promise<Record<string, unknown>> {
  const search = sanitiseSearchQuery(typeof opts.search === "string" ? opts.search : "");
  if (!search) throw new Error("mapbox-geocoding: search is required.");
  const params = new URLSearchParams();
  const country = cleanCountry(opts.country);
  const types = cleanTypes(opts.types);
  if (country) params.set("country", country);
  if (types) params.set("types", types);
  const qs = params.toString();
  return callMapbox(
    sender,
    "GET",
    `/geocoding/v5/mapbox.places/${encodeURIComponent(search)}.json${qs ? `?${qs}` : ""}`,
    { requireFeatures: true, tokenMessage: GET_TOKEN_MESSAGE },
  );
}

/** Reverse geocode: GET /geocoding/v5/mapbox.places/{lng},{lat}.json */
export async function geocodeReverse(
  opts: { lng: number; lat: number },
  sender: AuthenticatedSender = refusingSender,
): Promise<Record<string, unknown>> {
  const [lng, lat] = validateCoord([opts.lng, opts.lat], 0);
  return callMapbox(
    sender,
    "GET",
    `/geocoding/v5/mapbox.places/${encodeURIComponent(`${lng},${lat}`)}.json`,
    { requireFeatures: true, tokenMessage: GET_TOKEN_MESSAGE },
  );
}

/** Directions: GET /directions/v5/mapbox/{profile}/{lng,lat;lng,lat}?geometries=geojson */
export async function computeDirections(
  opts: { profile?: string; coordinates: unknown[] },
  sender: AuthenticatedSender = refusingSender,
): Promise<Record<string, unknown>> {
  const profile = validateDirectionsProfile(opts.profile ?? "driving-traffic");
  const raw = Array.isArray(opts.coordinates) ? opts.coordinates : [];
  if (raw.length < 2) throw new Error("mapbox-geocoding: at least 2 coordinates required.");
  const coords = raw.map((c, i) => validateCoord(c, i));
  const coordStr = coords.map(([lng, lat]) => `${lng},${lat}`).join(";");
  try {
    return await callMapbox(
      sender,
      "GET",
      `/directions/v5/mapbox/${encodeURIComponent(profile)}/${encodeURIComponent(coordStr)}?geometries=geojson`,
      { requireFeatures: true, tokenMessage: GET_TOKEN_MESSAGE },
    );
  } catch (e) {
    if (e instanceof MapboxExtensionError && e.code === MAPBOX_ERROR_CODE.NO_RESULT) {
      throw new MapboxExtensionError(
        MAPBOX_ERROR_CODE.ROUTE_NOT_FOUND,
        "No route found for the given coordinates and profile.",
      );
    }
    throw e;
  }
}

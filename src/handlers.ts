/**
 * k9o-mapbox-geocoding: request handlers, with their dependencies injected.
 *
 * These hold NO vendor credential. The Mapbox calls go through an
 * `AuthenticatedSender` (src/outbound.ts); the audit sink is
 * injected so the handlers can be exercised without a live client. main.ts
 * binds them to the extension client and registers the BFF routes.
 */

import {
  cleanCountry,
  cleanTypes,
  computeDirections,
  geocodeForward,
  geocodeReverse,
  refusingSender,
  type AuthenticatedSender,
} from "./outbound.ts";
import { MapboxExtensionError, MAPBOX_ERROR_CODE } from "./errors.ts";
import { effectiveSettings, type MapboxSettings } from "./settings.ts";
import { sanitiseSearchQuery, validateCoord, validateDirectionsProfile } from "./validate.ts";

export type HandlerResponse = { status: number; body: unknown };

export type HandlerDeps = {
  audit: { emit(event: string, data: Record<string, unknown>): Promise<unknown> };
  sender?: AuthenticatedSender;
  /** Effective install settings; defaults to the spec defaults (src/settings.ts). */
  settings?: MapboxSettings;
};

// ---------------------------------------------------------------------------
// Retired credential-handling entry points
// ---------------------------------------------------------------------------

/** Why every credential-handling entry point refuses. */
export const RETIRED_MESSAGE =
  "Mapbox install and configure are retired until the platform's credential service is available. An extension may not hold a vendor access token, so the token is bound and attached by the platform, which does not offer authenticated send to extensions yet (ruling 2026-10-10).";

function retired(): MapboxExtensionError {
  return new MapboxExtensionError(MAPBOX_ERROR_CODE.CREDENTIAL_BROKER_UNAVAILABLE, RETIRED_MESSAGE);
}

/** Retired (was POST /hooks/enable, which encrypted the access token): refuses. */
export async function enable(..._args: unknown[]): Promise<never> {
  throw retired();
}

/** Retired (was POST /hooks/configure, which re-encrypted the token): refuses. */
export async function configure(..._args: unknown[]): Promise<never> {
  throw retired();
}

/** Nothing is held, so there is nothing to clear. Still emits the audit event. */
export async function purge(deps: Pick<HandlerDeps, "audit">): Promise<HandlerResponse> {
  await deps.audit.emit("extension.mapbox-geocoding.install.removed", {});
  return { status: 200, body: { ok: true } };
}

/** Retired: nothing is held, so there is nothing to clear. */
export function uninstall(): void {}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

type Body = Record<string, unknown> | null;

export async function forwardGeocode(body: Body, deps: HandlerDeps): Promise<HandlerResponse> {
  const sender = deps.sender ?? refusingSender;
  const search = sanitiseSearchQuery(typeof body?.["search"] === "string" ? body["search"] : "");
  if (!search) return { status: 400, body: { error: "search is required." } };

  const country = cleanCountry(typeof body?.["country"] === "string" ? body["country"] : undefined);
  const types = cleanTypes(
    Array.isArray(body?.["types"]) ? (body["types"] as string[]) : undefined,
  );
  const settings = deps.settings ?? effectiveSettings();
  const auditEnabled = settings.audit_api_calls_enabled;

  const result = await geocodeForward(
    { search, ...(country ? { country } : {}), ...(types ? { types: types.split(",") } : {}) },
    sender,
  );

  if (auditEnabled) {
    await deps.audit.emit("extension.mapbox-geocoding.geocode.completed", { op: "forward" });
  }
  return { status: 200, body: result };
}

export async function reverseGeocode(body: Body, deps: HandlerDeps): Promise<HandlerResponse> {
  const sender = deps.sender ?? refusingSender;
  const lng = typeof body?.["lng"] === "number" ? body["lng"] : NaN;
  const lat = typeof body?.["lat"] === "number" ? body["lat"] : NaN;
  if (Number.isNaN(lng) || Number.isNaN(lat)) {
    return { status: 400, body: { error: "lng and lat are required numbers." } };
  }
  validateCoord([lng, lat], 0);

  const settings = deps.settings ?? effectiveSettings();
  const auditEnabled = settings.audit_api_calls_enabled;

  const result = await geocodeReverse({ lng, lat }, sender);

  if (auditEnabled) {
    await deps.audit.emit("extension.mapbox-geocoding.geocode.completed", { op: "reverse" });
  }
  return { status: 200, body: result };
}

export async function directionsCompute(body: Body, deps: HandlerDeps): Promise<HandlerResponse> {
  const sender = deps.sender ?? refusingSender;
  const rawCoords = Array.isArray(body?.["coordinates"]) ? (body["coordinates"] as unknown[]) : [];
  const profile = validateDirectionsProfile(
    typeof body?.["profile"] === "string" ? body["profile"] : "driving-traffic",
  );
  if (rawCoords.length < 2) return { status: 400, body: { error: "At least 2 coordinates required." } };

  const settings = deps.settings ?? effectiveSettings();
  const auditEnabled = settings.audit_api_calls_enabled;

  const coords = rawCoords.map((c, i) => validateCoord(c, i));

  const result = await computeDirections({ profile, coordinates: coords }, sender);

  if (auditEnabled) {
    await deps.audit.emit("extension.mapbox-geocoding.geocode.completed", { op: "directions" });
  }
  return { status: 200, body: result };
}

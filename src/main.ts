/**
 * k9o-mapbox-geocoding: main entry point.
 *
 * RETIRED credential handling: no extension holds
 * a vendor credential, at install, at rest or at use. The Mapbox access token
 * is bound by the platform and attached to outbound calls inside the platform
 * boundary; that authenticated-send verb is not extension-callable yet. Until
 * it is, /hooks/enable and /hooks/configure refuse, and every Mapbox call
 * refuses with MAPBOX_GEOCODING_CREDENTIAL_BROKER_UNAVAILABLE (src/outbound.ts).
 *
 * Registers BFF handlers for:
 *   POST /hooks/enable        retired: refuses
 *   POST /hooks/purge         harmless no-op (audit only)
 *   POST /hooks/configure     retired: refuses
 *   POST /geocode/forward     address -> ranked candidates
 *   POST /geocode/reverse     lng/lat -> address candidates
 *   POST /directions/compute  route computation
 *
 * Handler logic lives in handlers.ts (dependencies injected); this file only
 * binds the extension client and registers routes.
 */

import type { BffNamespace, DispatchContext, ExtensionClient } from "@k9o/extension-runtime";
import type { AuthenticatedSender } from "./outbound.ts";
import {
  configure,
  directionsCompute,
  enable,
  forwardGeocode,
  purge,
  reverseGeocode,
  type HandlerDeps,
} from "./handlers.ts";

export {
  enable,
  configure,
  purge,
  uninstall,
  RETIRED_MESSAGE,
  forwardGeocode,
  reverseGeocode,
  directionsCompute,
  type HandlerDeps,
  type HandlerResponse,
} from "./handlers.ts";

// Outbound operations (behind the authenticated-send seam; refuse by default).
export {
  geocodeForward,
  geocodeReverse,
  computeDirections,
  refusingSender,
  MAPBOX_API_ROLE,
  type AuthenticatedSender,
  type SenderRequest,
  type SenderResponse,
  type ForwardGeocodeOptions,
} from "./outbound.ts";

type Body = Record<string, unknown> | null;

/** The routes this package serves. */
export const ROUTE_PATHS = ["/hooks/enable", "/hooks/purge", "/hooks/configure", "/geocode/forward", "/geocode/reverse", "/directions/compute"] as const;

/**
 * Register the BFF routes on a `bff` namespace. Importing this module creates no client and registers nothing; the callback
 * client is built from each request's dispatch context, because the plugin token rides each frame and a load-time client goes
 * stale in a warm sandbox.
 */
export function registerRoutes(
  bff: BffNamespace,
  clientFor: (ctx: DispatchContext) => Pick<ExtensionClient, "audit">,
  senderFor?: (ctx: DispatchContext) => AuthenticatedSender,
): void {
  const depsFor = (ctx: DispatchContext): HandlerDeps => {
    const k9o = clientFor(ctx);
    const deps: HandlerDeps = { audit: k9o.audit };
    if (senderFor !== undefined) deps.sender = senderFor(ctx);
    return deps;
  };

  bff.handle("/hooks/enable", async () => {
    await enable();
    return { status: 200, body: { ok: true } };
  });

  bff.handle("/hooks/purge", async (_req, ctx) => purge(depsFor(ctx)));

  bff.handle("/hooks/configure", async () => {
    await configure();
    return { status: 200, body: { ok: true } };
  });

  bff.handle("/geocode/forward", async (req, ctx) => forwardGeocode(req.body as Body, depsFor(ctx)));
  bff.handle("/geocode/reverse", async (req, ctx) => reverseGeocode(req.body as Body, depsFor(ctx)));
  bff.handle("/directions/compute", async (req, ctx) => directionsCompute(req.body as Body, depsFor(ctx)));
}

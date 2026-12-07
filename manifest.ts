/**
 * k9o-mapbox-geocoding — geospatial enrichment Circuit connector.
 *
 * Forward/reverse geocoding and Directions. There is no token-minting operation: a minted token is a new
 * usable credential handed to the extension, so the `/tokens/v2` call is not made and no route serves it.
 * WASM runtime. Holds no tables: forward, reverse and directions lookups are not stored, every call goes to the vendor
 * (an address- or coordinate-keyed cache has no subject). Migration 002 drops the `mapbox_token_grants` table
 * that earlier versions created.
 *
 * This package holds NO vendor credential. `requires` declares the role `mapbox-api` (issuer
 * `mapbox-geocoding`, shape `bearer`, host `api.mapbox.com`). Mapbox reads the token from the `access_token` query parameter, so
 * the platform places it on the URL that goes out, from its issuer registry; the install screen says the token travels in the
 * URL. The extension sends a path and its own non-secret query only (src/route-sender.ts, built per request in src/background.ts)
 * and never holds, builds or places the token. Every operation sends under this role: geocodeForward, geocodeReverse and
 * computeDirections (all GET).
 *
 * No `hooks` declared. The routes are served by the sandbox function `bff` (src/background.ts), named as runtime_api.function.
 *
 * Schema (k9o_<proj_id>_ext_mapbox_geocoding): no tables. 001 created mapbox_token_grants; 002 drops it.
 */

import type { Manifest, Permission, FeatureFlagDeclaration } from "@k9o/extension-manifest";
import { MANIFEST_VERSION_V2_LAUNCH } from "@k9o/extension-manifest";

type SecretsPermission = {
  readonly resource: "secrets";
  readonly action: "read";
  readonly qualifier: string;
};

type ExtendedPermission = Permission | SecretsPermission;

type MapboxManifest = Omit<Manifest, "permissions"> & {
  readonly permissions: readonly ExtendedPermission[];
  readonly feature_flags?: readonly FeatureFlagDeclaration[];
};

export const manifest: MapboxManifest = {
  manifest_version: MANIFEST_VERSION_V2_LAUNCH,
  slug: "mapbox-geocoding",
  name: "Mapbox Geocoding",
  version: "1.2.0",

  publisher: {
    name: "Kilimanjaro",
    url: "https://kilimanjaro.dev"
  },

  description:
    "Mapbox Geocoding: forward/reverse geocoding, bulk address resolution, directions and map-matching — GDPR-friendly geospatial enrichment.",

  permissions: [
    { domain: "egress", action: "authenticated_send", qualifier: ["mapbox-api"] },
  ],

  requires: [
    {
      role: "mapbox-api",
      issuer: "mapbox-geocoding",
      shape: "bearer",
      destination_hosts: ["api.mapbox.com"],
    },
  ],

  surfaces: {
    console: null,
    runtime_api: { function: "bff" },
    background_logic: {
      runtime_tier: "wasm",
      functions: [
        {
          name: "bff",
          runtime: "bun",
          tier: "sandbox",
          entry_point: "src/background.ts",
          description: "Serves the geocoding and directions routes.",
        },
      ],
    },
  },

  schema: {
    tables: [],
    migrations: "./migrations/",
  },

  feature_flags: [
    {
      key: "audit_api_calls_enabled",
      default: false,
      description: "Emit `extension.mapbox-geocoding.geocode.completed` audit events per outbound call.",
      scope: "project",
    },
    {
      key: "enable_bulk_geocoding",
      default: true,
      description: "Enable batch address resolution (multiple addresses in a single workflow step).",
      scope: "project",
    },
  ] satisfies readonly FeatureFlagDeclaration[],

  attribution: {
    built_by: "kilimanjaro",
    function_category: "data-enrichment",
  },

};

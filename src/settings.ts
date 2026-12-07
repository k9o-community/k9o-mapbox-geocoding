/**
 * Effective install settings for k9o-mapbox-geocoding.
 *
 * The platform offers no install-settings reader to an extension yet, so the
 * SPEC DEFAULT applies and no request value is read (settings are never
 * read from the request body). Handlers take
 * these through `HandlerDeps.settings`, so a test can inject another value.
 *
 * Defaults: the default feature flags.
 */

export type MapboxSettings = {
  /** §14 `audit_api_calls_enabled`, default false (opt-in per-call audit emit). */
  audit_api_calls_enabled: boolean;
  /** §14 `enable_bulk_geocoding`, default true. No handler reads it yet. */
  enable_bulk_geocoding: boolean;
};

export const DEFAULT_SETTINGS: Readonly<MapboxSettings> = Object.freeze({
  audit_api_calls_enabled: false,
  enable_bulk_geocoding: true,
});

/** The settings in effect: the spec defaults. */
export function effectiveSettings(): MapboxSettings {
  return { ...DEFAULT_SETTINGS };
}

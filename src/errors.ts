/**
 * MAPBOX_GEOCODING_* extension-typed-binding error codes per spec §10.
 * Rule 1: extension namespace only.
 * Rule 2: SCREAMING_SNAKE slug prefix (MAPBOX_GEOCODING_*).
 *
 * Platform errors (K9O_VALIDATION_ERROR, K9O_UNAUTHORIZED, K9O_FORBIDDEN,
 * K9O_BFF_INTERNAL_ERROR) are substrate-emitted and NOT redeclared here.
 */

export const MAPBOX_ERROR_CODE = {
  /** Mapbox rejected the access token or it lacks required scope. */
  TOKEN_INVALID: "MAPBOX_GEOCODING_TOKEN_INVALID",

  /** Geocode / reverse-geocode returned no candidate. */
  NO_RESULT: "MAPBOX_GEOCODING_NO_RESULT",

  /** Directions found no route for the given coordinates and profile. */
  ROUTE_NOT_FOUND: "MAPBOX_GEOCODING_ROUTE_NOT_FOUND",

  /** Mapbox API rate limit hit. */
  API_RATE_LIMITED: "MAPBOX_GEOCODING_API_RATE_LIMITED",

  /**
   * The platform's authenticated-send verb is not extension-callable yet, so
   * every Mapbox call (and every credential-handling entry point) refuses.
   */
  CREDENTIAL_BROKER_UNAVAILABLE: "MAPBOX_GEOCODING_CREDENTIAL_BROKER_UNAVAILABLE",
} as const;

export type MapboxErrorCode = (typeof MAPBOX_ERROR_CODE)[keyof typeof MAPBOX_ERROR_CODE];

export const MAPBOX_ERROR_HTTP_STATUS: Record<MapboxErrorCode, number> = {
  MAPBOX_GEOCODING_TOKEN_INVALID: 403,
  MAPBOX_GEOCODING_NO_RESULT: 404,
  MAPBOX_GEOCODING_ROUTE_NOT_FOUND: 404,
  MAPBOX_GEOCODING_API_RATE_LIMITED: 429,
  MAPBOX_GEOCODING_CREDENTIAL_BROKER_UNAVAILABLE: 503,
};

export class MapboxExtensionError extends Error {
  readonly code: MapboxErrorCode;
  readonly httpStatus: number;
  /** The platform's status and code on a refused authenticated send; never a message or a request value. */
  readonly details?: Record<string, unknown>;
  constructor(code: MapboxErrorCode, message: string, options?: { cause?: unknown; details?: Record<string, unknown> }) {
    super(message, { cause: options?.cause });
    this.name = "MapboxExtensionError";
    this.code = code;
    this.httpStatus = MAPBOX_ERROR_HTTP_STATUS[code];
    if (options?.details !== undefined) this.details = options.details;
  }
}

import { describe, expect, test } from "bun:test";
import {
  sanitiseSearchQuery,
  validateDirectionsProfile,
  validateCoord,
} from "../src/validate.ts";
import { MapboxExtensionError, MAPBOX_ERROR_CODE } from "../src/errors.ts";

describe("sanitiseSearchQuery", () => {
  test("trims whitespace", () => {
    expect(sanitiseSearchQuery("  Washington DC  ")).toBe("Washington DC");
  });

  test("strips control characters", () => {
    expect(sanitiseSearchQuery("1600 Penn\x00\x1F")).toBe("1600 Penn");
  });

  test("caps at 256 chars", () => {
    expect(sanitiseSearchQuery("a".repeat(300)).length).toBe(256);
  });
});

describe("validateDirectionsProfile", () => {
  test("accepts known profiles", () => {
    expect(validateDirectionsProfile("driving-traffic")).toBe("driving-traffic");
    expect(validateDirectionsProfile("walking")).toBe("walking");
    expect(validateDirectionsProfile("cycling")).toBe("cycling");
  });

  test("rejects unknown profile", () => {
    expect(() => validateDirectionsProfile("flying")).toThrow(/unknown directions profile/);
  });
});

describe("validateCoord", () => {
  test("accepts valid [lng, lat] pair", () => {
    expect(validateCoord([-77.0365, 38.8977], 0)).toEqual([-77.0365, 38.8977]);
  });

  test("rejects lat out of range", () => {
    expect(() => validateCoord([0, 91], 0)).toThrow(/lat/);
  });

  test("rejects lng out of range", () => {
    expect(() => validateCoord([181, 0], 0)).toThrow(/lng/);
  });

  test("rejects non-array input", () => {
    expect(() => validateCoord("not a coord", 0)).toThrow();
  });

  test("rejects array with wrong length", () => {
    expect(() => validateCoord([1, 2, 3], 0)).toThrow();
  });
});


describe("MapboxExtensionError", () => {
  test("TOKEN_INVALID maps to 403", () => {
    const err = new MapboxExtensionError(MAPBOX_ERROR_CODE.TOKEN_INVALID, "bad token");
    expect(err.httpStatus).toBe(403);
    expect(err.code).toBe("MAPBOX_GEOCODING_TOKEN_INVALID");
  });

  test("NO_RESULT maps to 404", () => {
    const err = new MapboxExtensionError(MAPBOX_ERROR_CODE.NO_RESULT, "no result");
    expect(err.httpStatus).toBe(404);
  });

  test("API_RATE_LIMITED maps to 429", () => {
    const err = new MapboxExtensionError(MAPBOX_ERROR_CODE.API_RATE_LIMITED, "rate limit");
    expect(err.httpStatus).toBe(429);
  });
});

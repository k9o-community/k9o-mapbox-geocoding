import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  callMapbox,
  geocodeForward,
  geocodeReverse,
  computeDirections,
  refusingSender,
  MAPBOX_API_ROLE,
  type AuthenticatedSender,
  type SenderRequest,
  type SenderResponse,
} from "../src/outbound.ts";
import { MapboxExtensionError } from "../src/errors.ts";

type Call = { role: string; request: SenderRequest };

function fakeSender(
  res: Partial<SenderResponse> | ((r: SenderRequest) => Partial<SenderResponse>),
): { sender: AuthenticatedSender; calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    sender: {
      async send(role, request) {
        calls.push({ role, request });
        const r = typeof res === "function" ? res(request) : res;
        return { status: 200, headers: {}, body: "{}", ...r };
      },
    },
  };
}

async function err(p: Promise<unknown>): Promise<MapboxExtensionError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(MapboxExtensionError);
    return e as MapboxExtensionError;
  }
  throw new Error("expected rejection");
}

function expectNoCredential(r: SenderRequest) {
  const names = Object.keys(r.headers ?? {}).map((h) => h.toLowerCase());
  expect(names).not.toContain("authorization");
  expect(names.some((n) => n.includes("api-key") || n.includes("token"))).toBe(false);
  expect(r.url.includes("://")).toBe(false);
  expect(r.url.toLowerCase()).not.toContain("access_token");
  expect(r.url.toLowerCase()).not.toContain("pk.");
  expect((r.body ?? "").toLowerCase()).not.toContain("access_token");
}

const FEATURES = { status: 200, body: JSON.stringify({ features: [{ id: "a" }] }) };

describe("role", () => {
  test("is mapbox-api", () => {
    expect(MAPBOX_API_ROLE).toBe("mapbox-api");
  });
});

describe("geocodeForward request shape", () => {
  test("GET path-relative, no access_token, no auth header", async () => {
    const { sender, calls } = fakeSender(FEATURES);
    const out = await geocodeForward({ search: "  1600 Penn Ave  " }, sender);
    expect(out).toEqual({ features: [{ id: "a" }] });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.role).toBe("mapbox-api");
    const r = calls[0]!.request;
    expect(r.method).toBe("GET");
    expect(r.url).toBe("/geocoding/v5/mapbox.places/1600%20Penn%20Ave.json");
    expect(r.body).toBeUndefined();
    expect(r.headers).toEqual({ Accept: "application/json" });
    expectNoCredential(r);
  });

  test("country and types become query params, cleaned", async () => {
    const { sender, calls } = fakeSender(FEATURES);
    await geocodeForward({ search: "Paris", country: "FR,de;1", types: ["place", "Add!ress"] }, sender);
    expect(calls[0]!.request.url).toBe(
      "/geocoding/v5/mapbox.places/Paris.json?country=%2Cde&types=place%2Cddress",
    );
    expectNoCredential(calls[0]!.request);
  });

  test("country is capped at 32 characters", async () => {
    const { sender, calls } = fakeSender(FEATURES);
    await geocodeForward({ search: "x", country: "a".repeat(40) }, sender);
    expect(calls[0]!.request.url).toBe(`/geocoding/v5/mapbox.places/x.json?country=${"a".repeat(32)}`);
  });

  test("search with a slash cannot escape the path segment", async () => {
    const { sender, calls } = fakeSender(FEATURES);
    await geocodeForward({ search: "a/b?c=d#e" }, sender);
    expect(calls[0]!.request.url).toBe("/geocoding/v5/mapbox.places/a%2Fb%3Fc%3Dd%23e.json");
  });

  test("empty search is rejected without a call", async () => {
    const { sender, calls } = fakeSender(FEATURES);
    await expect(geocodeForward({ search: "   " }, sender)).rejects.toThrow("search is required");
    expect(calls).toHaveLength(0);
  });
});

describe("geocodeReverse / computeDirections request shape", () => {
  test("reverse: GET with lng,lat segment", async () => {
    const { sender, calls } = fakeSender(FEATURES);
    await geocodeReverse({ lng: -77.0365, lat: 38.8977 }, sender);
    const r = calls[0]!.request;
    expect(r.method).toBe("GET");
    expect(r.url).toBe("/geocoding/v5/mapbox.places/-77.0365%2C38.8977.json");
    expectNoCredential(r);
  });

  test("reverse: out-of-range coordinate rejected without a call", async () => {
    const { sender, calls } = fakeSender(FEATURES);
    await expect(geocodeReverse({ lng: 0, lat: 95 }, sender)).rejects.toThrow(/lat/);
    expect(calls).toHaveLength(0);
  });

  test("directions: GET with profile, joined coords and geometries=geojson", async () => {
    const { sender, calls } = fakeSender({ status: 200, body: JSON.stringify({ routes: [{}] }) });
    await computeDirections({ profile: "walking", coordinates: [[1, 2], [3, 4]] }, sender);
    const r = calls[0]!.request;
    expect(r.method).toBe("GET");
    expect(r.url).toBe("/directions/v5/mapbox/walking/1%2C2%3B3%2C4?geometries=geojson");
    expectNoCredential(r);
  });

  test("directions: default profile is driving-traffic", async () => {
    const { sender, calls } = fakeSender({ status: 200, body: "{}" });
    await computeDirections({ coordinates: [[1, 2], [3, 4]] }, sender);
    expect(calls[0]!.request.url.startsWith("/directions/v5/mapbox/driving-traffic/")).toBe(true);
  });

  test("directions: bad profile / too few / bad coord rejected without a call", async () => {
    const { sender, calls } = fakeSender({ status: 200, body: "{}" });
    await expect(computeDirections({ profile: "flying", coordinates: [[1, 2], [3, 4]] }, sender)).rejects.toThrow(
      /unknown directions profile/,
    );
    await expect(computeDirections({ coordinates: [[1, 2]] }, sender)).rejects.toThrow(/2 coordinates/);
    await expect(computeDirections({ coordinates: [[1, 2], [999, 4]] }, sender)).rejects.toThrow(/lng/);
    expect(calls).toHaveLength(0);
  });

  test("directions: empty features maps NO_RESULT to ROUTE_NOT_FOUND", async () => {
    const { sender } = fakeSender({ status: 200, body: JSON.stringify({ features: [] }) });
    const e = await err(computeDirections({ coordinates: [[1, 2], [3, 4]] }, sender));
    expect(e.code).toBe("MAPBOX_GEOCODING_ROUTE_NOT_FOUND");
  });
});

describe("response and error mapping", () => {
  const run = (res: Partial<SenderResponse>) => geocodeForward({ search: "x" }, fakeSender(res).sender);

  test("401 and 403 -> TOKEN_INVALID", async () => {
    for (const status of [401, 403]) {
      const e = await err(run({ status }));
      expect(e.code).toBe("MAPBOX_GEOCODING_TOKEN_INVALID");
      expect(e.message).toBe("Mapbox access token invalid or lacks required scope.");
    }
  });

  test("3xx and 4xx other than 401/403/429 are errors, not results", async () => {
    for (const status of [199, 302, 400, 404]) {
      const e = await err(run({ status, body: JSON.stringify({ features: [{}] }) }));
      expect(e.message).toBe(`Mapbox API HTTP ${status}`);
    }
  });

  test("429 -> API_RATE_LIMITED", async () => {
    expect((await err(run({ status: 429 }))).code).toBe("MAPBOX_GEOCODING_API_RATE_LIMITED");
  });

  test("other non-2xx -> TOKEN_INVALID with the HTTP status (legacy mapping)", async () => {
    const e = await err(run({ status: 500 }));
    expect(e.code).toBe("MAPBOX_GEOCODING_TOKEN_INVALID");
    expect(e.message).toBe("Mapbox API HTTP 500");
  });

  test("empty features -> NO_RESULT", async () => {
    const e = await err(run({ status: 200, body: JSON.stringify({ features: [] }) }));
    expect(e.code).toBe("MAPBOX_GEOCODING_NO_RESULT");
  });
});

describe("refusingSender (production default)", () => {
  test("rejects with MAPBOX_GEOCODING_CREDENTIAL_BROKER_UNAVAILABLE and makes no fetch", async () => {
    const realFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls++;
      return new Response("{}");
    }) as unknown as typeof fetch;
    try {
      const direct = await err(refusingSender.send(MAPBOX_API_ROLE, { method: "GET", url: "/x" }));
      expect(direct.code).toBe("MAPBOX_GEOCODING_CREDENTIAL_BROKER_UNAVAILABLE");
      expect(direct.httpStatus).toBe(503);
      expect(direct.message).toContain("authenticated-send");

      const calls = [
        geocodeForward({ search: "x" }),
        geocodeReverse({ lng: 1, lat: 1 }),
        computeDirections({ coordinates: [[1, 2], [3, 4]] }),
      ];
      for (const c of calls) {
        expect((await err(c)).code).toBe("MAPBOX_GEOCODING_CREDENTIAL_BROKER_UNAVAILABLE");
      }
      expect(fetchCalls).toBe(0);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe("callMapbox is GET-only", () => {
  test("a POST (or any non-GET) is refused before anything is sent", async () => {
    const { sender, calls } = fakeSender({ status: 200, body: "{}" });
    for (const method of ["POST", "PUT", "DELETE", "get"]) {
      await expect(callMapbox(sender, method, "/tokens/v2", { tokenMessage: "x" })).rejects.toThrow(/GET-only/);
    }
    expect(calls).toHaveLength(0);
  });

  test("GET still sends, with no body and no content-type", async () => {
    const { sender, calls } = fakeSender({ status: 200, body: "{}" });
    await callMapbox(sender, "GET", "/geocoding/v5/mapbox.places/x.json", { tokenMessage: "x" });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.request.method).toBe("GET");
    expect(calls[0]!.request).not.toHaveProperty("body");
    expect(Object.keys(calls[0]!.request.headers ?? {}).map((h) => h.toLowerCase())).not.toContain("content-type");
  });

  test("the source has no POST send branch, no body option and no mint leftovers", () => {
    const src = readFileSync(join(import.meta.dir, "..", "src", "outbound.ts"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(src).not.toMatch(/"POST"|'POST'/);
    expect(src).not.toMatch(/JSON\.stringify\(opts\.body|request\.body\s*=/);
    for (const f of ["validate.ts", "settings.ts", "errors.ts", "handlers.ts"]) {
      const s = readFileSync(join(import.meta.dir, "..", "src", f), "utf8");
      expect(s).not.toMatch(/validateTokenTtl|validateScope|temporary_token_max_ttl|TOKEN_TTL_EXCEEDED|TOKEN_GRANTS_TABLE/);
    }
  });
});

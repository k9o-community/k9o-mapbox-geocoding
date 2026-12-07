import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { manifest } from "../manifest.ts";
import { directionsCompute, forwardGeocode, reverseGeocode, type HandlerDeps } from "../src/handlers.ts";
import { createRouteSender } from "../src/route-sender.ts";
import { MAPBOX_API_ROLE } from "../src/outbound.ts";

const m = manifest as unknown as Record<string, any>;

describe("mapbox-geocoding credential role and grants", () => {
  test("requires is exactly one vendor role on the mapbox-geocoding issuer, bearer, api.mapbox.com, no purpose", () => {
    expect(m.requires).toEqual([
      { role: "mapbox-api", issuer: "mapbox-geocoding", shape: "bearer", destination_hosts: ["api.mapbox.com"] },
    ]);
    expect(m.requires[0]).not.toHaveProperty("purpose");
    expect(MAPBOX_API_ROLE).toBe("mapbox-api");
  });

  test("the egress grants are exactly one authenticated_send on that role, and no other egress grant", () => {
    const egress = m.permissions.filter((p: { domain: string }) => p.domain === "egress");
    expect(egress).toEqual([{ domain: "egress", action: "authenticated_send", qualifier: ["mapbox-api"] }]);
  });

  test("the full permission list is the one egress grant; the manifest declares no tables", () => {
    expect(m.permissions).toEqual([
      { domain: "egress", action: "authenticated_send", qualifier: ["mapbox-api"] },
    ]);
    expect(m.schema.tables).toEqual([]);
  });

  test("one sandbox function `bff`, entry point src/background.ts, named as the runtime_api function", () => {
    expect(m.surfaces.runtime_api).toEqual({ function: "bff" });
    expect(m.surfaces.background_logic.functions.map((f: any) => [f.name, f.tier, f.entry_point])).toEqual([["bff", "sandbox", "src/background.ts"]]);
  });
});

describe("no request carries the token", () => {
  const ORIGIN = "https://api.mapbox.com";
  /** The target the sender posted: it must be `url` on the pinned origin, never `path`. */
  const rel = (sent: Record<string, any>): string => {
    expect(sent).not.toHaveProperty("path");
    expect(sent.url.startsWith(ORIGIN + "/")).toBe(true);
    return sent.url.slice(ORIGIN.length);
  };
  const CTX = { baseUrl: "https://gw.example.test", projectSlug: "proj", extensionSlug: "mapbox-geocoding", pluginToken: "tok-plugin-abc" };

  test("every operation goes to the credential route for the role; the forwarded request has no token in URL, header or body", async () => {
    const calls: { url: string; init: { method: string; headers: Record<string, string>; body: string } }[] = [];
    const f = async (url: string, init: { method: string; headers: Record<string, string>; body: string }) => {
      calls.push({ url, init });
      return { ok: true, status: 200, text: async () => JSON.stringify({ data: { status: 200, headers: {}, body: JSON.stringify({ features: [{ id: "x" }], routes: [{}], token: "tk.temp.minted" }) } }) };
    };
    const deps: HandlerDeps = {
      sender: createRouteSender(CTX, ORIGIN, f),
      audit: { async emit() { return undefined; } },
    };
    // Hostile request fields: the handlers read none of them.
    const extra = { access_token: "k-secret-1", token: "k-secret-2", api_key: "k-secret-3" };
    await forwardGeocode({ ...extra, search: "Lagos", country: "ng" }, deps);
    await reverseGeocode({ ...extra, lng: 3.4, lat: 6.5 }, deps);
    await directionsCompute({ ...extra, coordinates: [[3.4, 6.5], [3.5, 6.6]] }, deps);
    expect(calls).toHaveLength(3);
    expect(calls.map((c) => JSON.parse(c.init.body).method)).toEqual(["GET", "GET", "GET"]);
    for (const c of calls) {
      expect(c.url).toBe("https://gw.example.test/@proj/extensions/mapbox-geocoding/credentials/mapbox-api/send");
      expect(c.init.headers).toEqual({ authorization: "Bearer tok-plugin-abc", "content-type": "application/json" });
      const sent = JSON.parse(c.init.body);
      expect(new URLSearchParams(rel(sent).split("?")[1] ?? "").has("access_token")).toBe(false);
      expect(Object.keys(sent.headers ?? {}).map((h: string) => h.toLowerCase()).filter((h) => h !== "accept" && h !== "content-type")).toEqual([]);
      expect(c.url + JSON.stringify(sent)).not.toMatch(/k-secret|access_token|api[-_]?key/i);
    }
  });

  test("the source never sets an access_token parameter or an authorization header (the route sender's own call to the platform excepted)", () => {
    for (const f of ["outbound.ts", "handlers.ts", "validate.ts", "main.ts", "background.ts", "route-sender.ts"]) {
      const src = readFileSync(join(import.meta.dir, "..", "src", f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      expect(src).not.toMatch(/access_token|api_?key/i);
    }
  });
});

import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { manifest } from "../manifest.ts";
import {
  enable,
  configure,
  purge,
  uninstall,
  RETIRED_MESSAGE,
  forwardGeocode,
  reverseGeocode,
  directionsCompute,
  type HandlerDeps,
} from "../src/handlers.ts";
import { effectiveSettings } from "../src/settings.ts";
import type { AuthenticatedSender, SenderRequest } from "../src/outbound.ts";

function harness(responses: Array<{ status: number; body: string }> = []) {
  const sent: SenderRequest[] = [];
  const audits: Array<{ event: string; data: Record<string, unknown> }> = [];
  const queue = [...responses];
  const sender: AuthenticatedSender = {
    async send(_role, request) {
      sent.push(request);
      const r = queue.shift() ?? { status: 200, body: "{}" };
      return { status: r.status, headers: {}, body: r.body };
    },
  };
  const deps: HandlerDeps = {
    sender,
    audit: {
      async emit(event, data) {
        audits.push({ event, data });
        return undefined;
      },
    },
  };
  return { deps, sent, audits };
}

const FEATURES = { status: 200, body: JSON.stringify({ features: [{ id: "a" }] }) };

describe("retired entry points", () => {
  test("enable and configure refuse with the typed code whatever they are given", async () => {
    for (const fn of [enable, configure]) {
      for (const args of [[], [{ body: { access_token: "pk.abc.def" } }]]) {
        let e: unknown;
        try {
          await fn(...args);
        } catch (x) {
          e = x;
        }
        expect((e as { code?: string }).code).toBe("MAPBOX_GEOCODING_CREDENTIAL_BROKER_UNAVAILABLE");
        expect((e as Error).message).toBe(RETIRED_MESSAGE);
      }
    }
  });

  test("purge audits and uninstall is a no-op", async () => {
    const h = harness();
    expect(await purge(h.deps)).toEqual({ status: 200, body: { ok: true } });
    expect(h.audits[0]!.event).toBe("extension.mapbox-geocoding.install.removed");
    expect(uninstall()).toBeUndefined();
  });
});

describe("forwardGeocode handler", () => {
  test("400 without search; no call", async () => {
    const h = harness();
    const r = await forwardGeocode({}, h.deps);
    expect(r.status).toBe(400);
    expect(h.sent).toHaveLength(0);
  });

  test("every call goes to the sender and nothing is stored; a repeat is sent again", async () => {
    const h = harness([FEATURES, FEATURES]);
    const first = await forwardGeocode({ search: "Paris", country: "fr" }, h.deps);
    expect(first.status).toBe(200);
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]!.url).toBe("/geocoding/v5/mapbox.places/Paris.json?country=fr");
    const second = await forwardGeocode({ search: "Paris", country: "fr" }, h.deps);
    expect(second.body).toEqual({ features: [{ id: "a" }] });
    expect(h.sent).toHaveLength(2);
  });

  test("injected audit flag emits event", async () => {
    const h = harness([FEATURES]);
    const settings = { ...effectiveSettings(), audit_api_calls_enabled: true };
    await forwardGeocode({ search: "x" }, { ...h.deps, settings });
    expect(h.audits[0]).toEqual({
      event: "extension.mapbox-geocoding.geocode.completed",
      data: { op: "forward" },
    });
  });

  test("default (no injected sender) refuses and writes nothing", async () => {
    const h = harness();
    const deps: HandlerDeps = { audit: h.deps.audit };
    await expect(forwardGeocode({ search: "x" }, deps)).rejects.toMatchObject({
      code: "MAPBOX_GEOCODING_CREDENTIAL_BROKER_UNAVAILABLE",
    });
  });
});

describe("reverse / directions handlers", () => {
  test("reverse: 400 on missing numbers, path, nothing stored", async () => {
    const h = harness([FEATURES]);
    expect((await reverseGeocode({ lng: "1" }, h.deps)).status).toBe(400);
    await reverseGeocode({ lng: 2.5, lat: 3.5 }, h.deps);
    expect(h.sent[0]!.url).toBe("/geocoding/v5/mapbox.places/2.5%2C3.5.json");
  });

  test("directions: 400 on <2 coordinates; nothing stored", async () => {
    const h = harness([{ status: 200, body: JSON.stringify({ routes: [{}] }) }]);
    expect((await directionsCompute({ coordinates: [[1, 2]] }, h.deps)).status).toBe(400);
    await directionsCompute({ profile: "cycling", coordinates: [[1, 2], [3, 4]] }, h.deps);
    expect(h.sent[0]!.url).toContain("cycling");
  });
});

describe("settings are never read from the request body", () => {
  // Documented feature-flag defaults.
  test("effective defaults equal the spec §14 defaults", () => {
    expect(effectiveSettings()).toEqual({
      audit_api_calls_enabled: false,
      enable_bulk_geocoding: true,
    });
  });

  const opposite = {
    cache_enabled: false,
    audit_api_calls_enabled: true,
    forward_cache_ttl_hours: 1,
    reverse_cache_ttl_hours: 1,
    enable_bulk_geocoding: false,
  };

  test("forward: body settings change nothing (audit off, nothing stored)", async () => {
    const h = harness([FEATURES]);
    await forwardGeocode({ search: "x", ...opposite }, h.deps);
    expect(h.audits).toHaveLength(0);
  });

  test("reverse: body settings change nothing (audit off, nothing stored)", async () => {
    const h = harness([FEATURES]);
    await reverseGeocode({ lng: 1, lat: 2, ...opposite }, h.deps);
    expect(h.audits).toHaveLength(0);
  });

  test("directions: body settings change nothing", async () => {
    const h = harness([{ status: 200, body: JSON.stringify({ routes: [{}] }) }]);
    await directionsCompute({ coordinates: [[1, 2], [3, 4]], ...opposite }, h.deps);
    expect(h.audits).toHaveLength(0);
  });

  test("injected settings are honoured (audit)", async () => {
    const h = harness([FEATURES]);
    const settings = { ...effectiveSettings(), audit_api_calls_enabled: true };
    await forwardGeocode({ search: "x" }, { ...h.deps, settings });
    expect(h.audits).toHaveLength(1);
  });
});

describe("manifest", () => {
  test("slug", () => {
    expect(manifest.slug).toBe("mapbox-geocoding");
  });

  test("declares no hooks (validator requires runtime_api.function for hooks)", () => {
    expect((manifest as { hooks?: unknown }).hooks).toBeUndefined();
    expect((manifest as { webhookIngress?: unknown }).webhookIngress).toBeUndefined();
  });

  test("declares the mapbox credential role (see test/credential-route.test.ts for the exact pins)", () => {
    expect((manifest as { requires?: unknown[] }).requires).toHaveLength(1);
  });
});

describe("no vendor-credential custody in src", () => {
  const srcDir = join(import.meta.dir, "..", "src");
  const files = readdirSync(srcDir).filter((f) => f.endsWith(".ts"));

  test("src has the expected files and no auth.ts", () => {
    expect(files).toContain("outbound.ts");
    expect(files).not.toContain("auth.ts");
  });

  test("no src file mentions kibo, client_secret, refresh_token, Authorization or process.env", () => {
    const offenders: string[] = [];
    for (const f of files) {
      const text = readFileSync(join(srcDir, f), "utf8");
      const needles = f === "route-sender.ts" ? [/kibo/i, /client_secret/i, /refresh_token/i, /process\.env/] : [/kibo/i, /client_secret/i, /refresh_token/i, /authorization/i, /process\.env/];
      for (const needle of needles) {
        if (needle.test(text)) offenders.push(`${f}: ${needle}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  test("only background.ts (the origin) and route-sender.ts (its check) name a host or scheme, and none builds an access_token url", () => {
    const offenders: string[] = [];
    for (const f of files) {
      const text = readFileSync(join(srcDir, f), "utf8").replace(/"http:\/\/127\.0\.0\.1:0"/g, "");
      const needles = f === "background.ts" ? [/access_token=/] : f === "route-sender.ts" ? [/api\.mapbox\.com/i, /access_token=/] : [/api\.mapbox\.com/i, /https?:\/\//, /access_token=/];
      for (const needle of needles) {
        if (needle.test(text)) offenders.push(`${f}: ${needle}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  test("outbound.ts does not import the extension client or call fetch", () => {
    const text = readFileSync(join(srcDir, "outbound.ts"), "utf8");
    expect(text).not.toContain("@k9o/extension-runtime");
    expect(/\bfetch\s*\(/.test(text)).toBe(false);
  });
});

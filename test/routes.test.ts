import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { manifest } from "../manifest.ts";
import * as main from "../src/main.ts";

describe("no module-load client, and per-request wiring", () => {
  test("main.ts never builds a client at import (it needs no K9O_PLUGIN_TOKEN)", () => {
    const src = readFileSync(join(import.meta.dir, "..", "src", "main.ts"), "utf8");
    expect(src).not.toMatch(/createExtensionClient\s*\(/);
  });

  test("registerRoutes registers every route and builds a client from each request's dispatch context", async () => {
    const registered = new Map<string, (req: { body?: unknown }, ctx: { client: { tag: string } }) => Promise<unknown>>();
    const bff = { handle: (p: string, h: never) => void registered.set(p, h) };
    const built: string[] = [];
    main.registerRoutes(bff as never, (ctx) => {
      built.push((ctx as unknown as { client: { tag: string } }).client.tag);
      const rows = async () => ({ rows: [] });
      return { tables: { query: rows, insert: rows, upsert: rows, update: rows, delete: rows }, audit: { emit: async () => {} }, workflow: { trigger: async () => {} } } as never;
    });
    expect([...registered.keys()]).toEqual([...main.ROUTE_PATHS]);
    for (const tag of ["frame-1", "frame-2"]) {
      for (const h of registered.values()) await h({ body: {} }, { client: { tag } }).catch(() => undefined);
    }
    expect(built).toContain("frame-1");
    expect(built).toContain("frame-2");
  });

  test("the manifest names the host function and grants no tables permission", () => {
    const m = manifest as unknown as Record<string, any>;
    expect(m.surfaces.runtime_api.function).toBe("bff");
    expect(m.surfaces.background_logic.functions.map((f: { name: string; tier: string }) => [f.name, f.tier])).toEqual([["bff", "sandbox"]]);
    expect(m.permissions.some((p: { domain: string }) => p.domain === "tables")).toBe(false);
  });

  test("the token-minting route is absent: not registered, no `tokens` path in openapi.yaml, no /tokens/ URL built in src", () => {
    expect([...main.ROUTE_PATHS]).not.toContain("/tokens/temporary");
    const registered: string[] = [];
    main.registerRoutes({ handle: (p: string) => void registered.push(p) } as never, () => ({}) as never);
    expect(registered.some((p) => p.includes("token"))).toBe(false);
    const root = join(import.meta.dir, "..");
    const yaml = join(root, "openapi.yaml");
    if (existsSync(yaml)) expect(readFileSync(yaml, "utf8")).not.toMatch(/^\s*\/?tokens/m);
    for (const f of readdirSync(join(root, "src"))) {
      const src = readFileSync(join(root, "src", f), "utf8");
      expect(src).not.toMatch(/\/tokens\//);
      expect(src).not.toMatch(/mintTemporaryToken|temporaryToken/);
    }
  });
});

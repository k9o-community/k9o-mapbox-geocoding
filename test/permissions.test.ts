import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { manifest } from "../manifest.ts";

const MIG = join(import.meta.dir, "..", "migrations");
const read = (f: string): string => readFileSync(join(MIG, f), "utf8");
const code = (s: string): string => s.replace(/--.*$/gm, "");

describe("mapbox-geocoding permissions", () => {
  test("no permission has the qualifier `*` (a grant the code does not use is cut)", () => {
    const wildcard = manifest.permissions.filter((p) => p.qualifier === "*" || (Array.isArray(p.qualifier) && p.qualifier.includes("*")));
    expect(wildcard).toEqual([]);
  });

  test("permissions are exactly the one egress grant: no tables permission of any action", () => {
    expect(manifest.permissions).toEqual([{ domain: "egress", action: "authenticated_send", qualifier: ["mapbox-api"] }]);
    expect(manifest.permissions.some((p) => p.domain === "tables")).toBe(false);
  });
});

describe("migration 002 drops mapbox_token_grants", () => {
  test("up drops the table", () => {
    expect(code(read("002_drop_token_grants.up.sql")).trim()).toBe("DROP TABLE IF EXISTS mapbox_token_grants;");
  });

  test("down recreates the table exactly as 001_init.up.sql creates it", () => {
    const create = (s: string): string => /CREATE TABLE IF NOT EXISTS mapbox_token_grants \([\s\S]*?\n\);/.exec(s)![0];
    expect(create(read("002_drop_token_grants.down.sql"))).toBe(create(read("001_init.up.sql")));
  });

  test("001 files are unchanged in kind: up creates, down drops", () => {
    expect(read("001_init.up.sql")).toContain("CREATE TABLE IF NOT EXISTS mapbox_token_grants");
    expect(read("001_init.down.sql")).toContain("DROP TABLE IF EXISTS mapbox_token_grants;");
  });

  test("the manifest declares no tables and no personal_data, and keeps the migrations directory", () => {
    const m = manifest as unknown as { schema: { tables: string[]; migrations: string }; personal_data?: unknown[] };
    expect(m.schema.tables).toEqual([]);
    expect(m.schema.migrations).toBe("./migrations/");
    expect(m.personal_data ?? []).toEqual([]);
  });
});

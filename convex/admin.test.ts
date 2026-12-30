import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseAdminIds } from "./adminAuth";

const src = readFileSync(join(__dirname, "admin.ts"), "utf8");

describe("the admin gate", () => {
  it("is the first thing every admin function does", () => {
    const fns = [...src.matchAll(/export const (\w+) = (?:query|mutation)\(\{[\s\S]*?handler: async \([^)]*\) => \{\s*([^\n]*)/g)];
    expect(fns.length).toBe([...src.matchAll(/^export const \w+ = /gm)].length);
    const open = fns.filter(([, name, first]) => (name === "me" ? !first.includes("adminUser(ctx)") : !first.startsWith("await requireAdmin(ctx);")));
    expect(open.map(([, name]) => name)).toEqual([]);
  });
  it("lets nobody in when the list is unset", () => {
    expect(parseAdminIds(undefined).size).toBe(0);
    expect(parseAdminIds("  ,  ").size).toBe(0);
  });
  it("reads ids split by commas, spaces or lines", () => {
    expect([...parseAdminIds("a, b\nc")]).toEqual(["a", "b", "c"]);
  });
  it("never returns a stored key or its hash", () => {
    expect(src).not.toMatch(/keyHash|k\.key\b/);
  });
});

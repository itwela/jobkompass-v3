import { describe, expect, it } from "vitest";
import schema from "./schema";
import {
  AUTH_TABLES,
  EMAIL_TABLES,
  emailSpellings,
  EXPORT_NAMES,
  EXPORT_TABLES,
  NOT_ACCOUNT_TABLES,
  OWNED_TABLES,
  exportRow,
  isDeleteConfirmed,
  ownerKeys,
} from "./accountTables";

const tables = (schema as any).tables as Record<string, any>;
const indexesOf = (table: string): { indexDescriptor: string; fields: string[] }[] =>
  tables[table][" indexes"]?.() ?? tables[table].indexes ?? [];

describe("account tables", () => {
  it("places every table in the schema: owned, sign-in, or not part of an account", () => {
    const placed = new Set<string>([...OWNED_TABLES.map((t) => t.table), "messages", ...AUTH_TABLES, ...EMAIL_TABLES.map((t) => t.table), ...Object.keys(NOT_ACCOUNT_TABLES)]);
    const unplaced = Object.keys(tables).filter((t) => !placed.has(t));
    // A new table must be added to convex/accountTables.ts so export and delete cover it.
    expect(unplaced).toEqual([]);
  });

  it("lists only tables that exist", () => {
    for (const name of [...OWNED_TABLES.map((t) => t.table), ...AUTH_TABLES, ...EMAIL_TABLES.map((t) => t.table), ...Object.keys(NOT_ACCOUNT_TABLES)]) {
      expect(Object.keys(tables)).toContain(name);
    }
  });

  it("uses an index that starts with the owner field", () => {
    for (const spec of OWNED_TABLES) {
      const index = indexesOf(spec.table).find((i) => i.indexDescriptor === spec.index);
      expect(index, `${spec.table}.${spec.index}`).toBeTruthy();
      expect(index!.fields[0], `${spec.table}.${spec.index}`).toBe(spec.field);
    }
  });

  it("reaches every email-keyed table through an index on email", () => {
    for (const spec of EMAIL_TABLES) {
      const index = indexesOf(spec.table).find((i) => i.indexDescriptor === spec.index);
      expect(index?.fields[0], spec.table).toBe("email");
    }
    expect(emailSpellings(" Ada@Example.com ")).toEqual(["Ada@Example.com", "ada@example.com"]);
    expect(emailSpellings("ada@example.com")).toEqual(["ada@example.com"]);
    expect(emailSpellings(undefined)).toEqual([]);
  });

  it("names every exported table", () => {
    for (const spec of EXPORT_TABLES) expect(EXPORT_NAMES[spec.table], spec.table).toBeTruthy();
  });

  it("never exports a key, token or hash", () => {
    const secretOf = (table: string) => OWNED_TABLES.find((t) => t.table === table)?.secret ?? [];
    expect(secretOf("extensionApiKeys")).toContain("key");
    expect(secretOf("agentApiKeys")).toContain("keyHash");
    expect(secretOf("emailAccounts")).toEqual(expect.arrayContaining(["accessToken", "refreshToken"]));
    expect(exportRow({ _id: "1", key: "jk_secret", createdAt: 5 }, ["key"])).toEqual({ _id: "1", createdAt: 5 });
  });
});

describe("delete confirmation", () => {
  it("accepts the word in any case, with spaces around it", () => {
    expect(isDeleteConfirmed("delete")).toBe(true);
    expect(isDeleteConfirmed("  DELETE ")).toBe(true);
  });
  it("refuses anything else", () => {
    for (const typed of ["", "delet", "delete my account", "yes"]) expect(isDeleteConfirmed(typed)).toBe(false);
  });
});

describe("ownerKeys", () => {
  it("is the user id, plus the stored copy only when it differs", () => {
    expect(ownerKeys("u1", "u1")).toEqual(["u1"]);
    expect(ownerKeys("u1", undefined)).toEqual(["u1"]);
    expect(ownerKeys("u1", "old")).toEqual(["u1", "old"]);
  });
});

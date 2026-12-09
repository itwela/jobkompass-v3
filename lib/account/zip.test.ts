import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { crc32, safeZipPath, zipBytes } from "./zip";
import { documentPath, exportEntries, exportFileName } from "./exportFile";
import { subscriptionsToCancel } from "./stripeStop";

const enc = new TextEncoder();
const hasUnzip = spawnSync("unzip", ["-v"]).status === 0;

describe("crc32", () => {
  it("matches the standard check value", () => {
    expect(crc32(enc.encode("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });
});

describe("safeZipPath", () => {
  it("keeps paths inside the archive", () => {
    expect(safeZipPath("/documents/../../etc/passwd")).toBe("documents/etc/passwd");
    expect(safeZipPath("a\\b//c")).toBe("a/b/c");
  });
});

describe("zipBytes", () => {
  it.skipIf(!hasUnzip)("writes an archive that unzip accepts and reads back byte for byte", () => {
    const binary = new Uint8Array(70_000).map((_, i) => (i * 31) % 256);
    const dir = mkdtempSync(join(tmpdir(), "jk-zip-"));
    const file = join(dir, "t.zip");
    writeFileSync(file, zipBytes([
      { path: "README.txt", data: enc.encode("hello\n") },
      { path: "documents/resumes/Résumé – Acme (2).pdf", data: binary },
      { path: "empty.txt", data: new Uint8Array() },
    ]));
    expect(execFileSync("unzip", ["-t", file]).toString()).toContain("No errors detected");
    expect(execFileSync("unzip", ["-p", file, "README.txt"]).toString()).toBe("hello\n");
    const back = execFileSync("unzip", ["-p", file, "documents/resumes/*.pdf"], { maxBuffer: 1 << 24 });
    expect(Buffer.compare(back, Buffer.from(binary))).toBe(0);
  });
});

describe("export file", () => {
  it("names the archive by day", () => {
    expect(exportFileName(new Date(2026, 11, 9, 15))).toBe("jobkompass-data-2026-12-09.zip");
  });

  it("gives repeated document names their own path", () => {
    const taken = new Set<string>();
    expect(documentPath("resumes", "Resume", taken)).toBe("documents/resumes/Resume.pdf");
    expect(documentPath("resumes", "resume", taken)).toBe("documents/resumes/resume (2).pdf");
    expect(documentPath("resumes", "Acme 11:35 PM", taken)).toBe("documents/resumes/Acme 11.35 PM.pdf");
    expect(documentPath("resumes", undefined, taken)).toBe("documents/resumes/resume (3).pdf");
    expect(documentPath("cover-letters", "../../x", taken)).toBe("documents/cover-letters/....x.pdf");
  });

  it("puts the readme, the data and the PDFs in the archive", () => {
    const now = new Date("2026-12-09T12:00:00Z");
    const entries = exportEntries({
      now,
      data: { profile: { email: "a@example.com" }, tables: { resumes: [{ name: "R", file: "documents/resumes/R.pdf" }], jobs: [] } },
      files: [{ path: "documents/resumes/R.pdf", data: enc.encode("%PDF") }],
      missing: ["Lost one"],
    });
    expect(entries.map((e) => e.path)).toEqual(["README.txt", "data.json", "documents/resumes/R.pdf"]);
    const json = JSON.parse(new TextDecoder().decode(entries[1].data));
    expect(json).toMatchObject({ format: "jobkompass-export", version: 1, profile: { email: "a@example.com" }, resumes: [{ name: "R" }], jobs: [] });
    const readme = new TextDecoder().decode(entries[0].data);
    expect(readme).toContain("resumes              1 record");
    expect(readme).toContain("Lost one");
  });
});

describe("subscriptionsToCancel", () => {
  it("cancels everything that could still charge, and leaves ended ones", () => {
    expect(subscriptionsToCancel([
      { id: "a", status: "active" }, { id: "b", status: "trialing" }, { id: "c", status: "past_due" },
      { id: "d", status: "canceled" }, { id: "e", status: "incomplete_expired" }, { id: "f", status: "unpaid" }, { id: "g", status: "paused" },
    ])).toEqual(["a", "b", "c", "f", "g"]);
  });
});

describe("stopBilling", () => {
  it("flags then cancels each live subscription, in order", async () => {
    const { stopBilling, ACCOUNT_DELETED_FLAG } = await import("./stripeStop");
    const calls: string[] = [];
    const stripe = { subscriptions: {
      list: async () => ({ data: [{ id: "a", status: "active" }, { id: "d", status: "canceled" }, { id: "t", status: "trialing" }] }),
      update: async (id: string, args: { metadata: Record<string, string> }) => { calls.push(`flag ${id} ${ACCOUNT_DELETED_FLAG in args.metadata}`); },
      cancel: async (id: string) => { calls.push(`cancel ${id}`); },
    } };
    expect(await stopBilling(stripe, "cus_1")).toEqual(["a", "t"]);
    expect(calls).toEqual(["flag a true", "cancel a", "flag t true", "cancel t"]);
  });

  it("stops at the first Stripe error so the caller deletes nothing", async () => {
    const { stopBilling } = await import("./stripeStop");
    const stripe = { subscriptions: {
      list: async () => { throw new Error("No such customer"); },
      update: async () => {}, cancel: async () => {},
    } };
    await expect(stopBilling(stripe, "cus_missing")).rejects.toThrow("No such customer");
  });
});

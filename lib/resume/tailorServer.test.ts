import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/onboarding/server", () => ({ compileResumePdf: vi.fn(), convexForCaller: vi.fn() }));
import { isPremiumRank, mergeAnswers } from "./tailorServer";

describe("isPremiumRank", () => {
  it("is premium from starter up", () => {
    expect(isPremiumRank(0)).toBe(false);
    expect(isPremiumRank(1)).toBe(true);
    expect(isPremiumRank(3)).toBe(true);
    expect(isPremiumRank(undefined)).toBe(false);
  });
});

describe("mergeAnswers", () => {
  it("keeps stored answers and lets a newer answer about the same bullet win", () => {
    const stored = [
      { section: "experience", index: 0, bullet: "Built the API", answer: "about 200 users", answeredAt: 1 },
      { section: "projects", index: 1, bullet: "Shipped app", answer: "3 weeks", answeredAt: 1 },
    ];
    const extra = [{ section: "experience", index: 0, bullet: "Built  the API", answer: "2,000 users" }];
    const merged = mergeAnswers(stored, extra);
    expect(merged).toHaveLength(2);
    expect(merged.find((a) => a.section === "experience")?.answer).toBe("2,000 users");
  });
});

import { getFunctionName } from "convex/server";
import { convexClientStore, withReservation } from "./tailorServer";

function recordingClient(fail?: string) {
  const calls: Array<{ fn: string; args: any }> = [];
  const client = {
    mutation: async (ref: any, args: any) => {
      const fn = getFunctionName(ref);
      calls.push({ fn, args });
      if (fn === fail) throw new Error("boom");
      return "id";
    },
  };
  return { client: client as any, calls };
}

describe("convexClientStore (security)", () => {
  it("never sends tailoredFrom from the client: only the open questions", async () => {
    const { client, calls } = recordingClient();
    await convexClientStore(client).setTailorMeta({
      resumeId: "r1" as any,
      tailoredFrom: { baseResumeId: "b1" as any },
      pendingQuestions: [],
    });
    expect(calls).toEqual([{ fn: "documents:setResumePendingQuestions", args: { resumeId: "r1", pendingQuestions: [] } }]);
  });

  it("records a rewrite in the same mutation as the swap, with the held slot", async () => {
    const { client, calls } = recordingClient();
    await convexClientStore(client, { rerunReservationId: "u1" as any }).replaceResume!({
      resumeId: "r1" as any, fileId: "f1" as any, fileName: "a.pdf", fileSize: 3, content: {} as any,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ fn: "documents:replaceResumeFile", args: { resumeId: "r1", newFileId: "f1", rerun: { reservationId: "u1" } } });
  });

  it("a rewrite without a reservation is still recorded (and checked) by the server", async () => {
    const { client, calls } = recordingClient();
    await convexClientStore(client).replaceResume!({ resumeId: "r1" as any, fileId: "f1" as any, fileName: "a.pdf", fileSize: 3, content: {} as any });
    expect(calls[0].args.rerun).toEqual({});
  });

  it("a new resume carries its reservation to the save", async () => {
    const { client, calls } = recordingClient();
    await convexClientStore(client, { reservationId: "u2" as any }).insertResume({
      name: "n", fileId: "f" as any, fileName: "f.pdf", fileSize: 1, content: {} as any, template: "jake", tailoring: { changes: [] } as any,
    });
    expect(calls[0]).toMatchObject({ fn: "documents:saveGeneratedResumeWithFile", args: { reservationId: "u2" } });
  });

  it("refreshes the tailoring record through the restricted mutation", async () => {
    const { client, calls } = recordingClient();
    await convexClientStore(client).setTailoring!("r1" as any, { changes: [] } as any);
    expect(calls[0].fn).toBe("documents:refreshResumeTailoring");
  });
});

describe("withReservation", () => {
  it("gives the slot back when the work fails", async () => {
    const { client, calls } = recordingClient();
    await expect(withReservation(client, { allowed: true, reservationId: "u1" as any }, async () => { throw new Error("tailor failed"); })).rejects.toThrow("tailor failed");
    expect(calls).toEqual([{ fn: "usage:releaseDocument", args: { reservationId: "u1" } }]);
  });

  it("keeps the slot when the work succeeds (the save confirmed it)", async () => {
    const { client, calls } = recordingClient();
    expect(await withReservation(client, { allowed: true, reservationId: "u1" as any }, async (id) => `saved with ${id}`)).toBe("saved with u1");
    expect(calls).toEqual([]);
  });
});

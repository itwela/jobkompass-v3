import { describe, expect, it, vi } from "vitest";
import { eraseAnalytics } from "./posthogErase";

const ok = (body: unknown = {}) => vi.fn(async () => new Response(JSON.stringify(body), { status: 202 })) as unknown as typeof fetch;

describe("eraseAnalytics", () => {
  it("does nothing without a personal key", async () => {
    const f = ok();
    expect(await eraseAnalytics(["u1"], {}, f)).toBe("notConfigured");
    expect(f).not.toHaveBeenCalled();
  });

  it("asks PostHog to delete the person, events and recordings", async () => {
    const f = ok({ persons_queued_for_deletion: 1 });
    expect(await eraseAnalytics(["u1", "u1", ""], { POSTHOG_PERSONAL_API_KEY: "k" }, f)).toBe("erased");
    const [url, init] = (f as any).mock.calls[0];
    expect(url).toBe("https://us.posthog.com/api/projects/644267/persons/bulk_delete/");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer k");
    expect(JSON.parse(init.body)).toEqual({ distinct_ids: ["u1"], delete_events: true, delete_recordings: true });
  });

  it("uses the configured project and host", async () => {
    const f = ok();
    await eraseAnalytics(["u1"], { POSTHOG_PERSONAL_API_KEY: "k", POSTHOG_PROJECT_ID: "7", POSTHOG_PRIVATE_HOST: "https://eu.posthog.com/" }, f);
    expect((f as any).mock.calls[0][0]).toBe("https://eu.posthog.com/api/projects/7/persons/bulk_delete/");
  });

  it("reports a failure and never throws", async () => {
    const env = { POSTHOG_PERSONAL_API_KEY: "k" };
    expect(await eraseAnalytics(["u1"], env, vi.fn(async () => new Response("no", { status: 403 })) as any)).toBe("failed");
    expect(await eraseAnalytics(["u1"], env, ok({ deletion_errors: [{ step: "x" }] }))).toBe("failed");
    expect(await eraseAnalytics(["u1"], env, vi.fn(async () => { throw new Error("down"); }) as any)).toBe("failed");
  });
});

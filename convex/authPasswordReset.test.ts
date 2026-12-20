import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { consumeOrFailOpen } = vi.hoisted(() => ({ consumeOrFailOpen: vi.fn() }));
vi.mock("./rateLimit", () => ({ consumeOrFailOpen }));

import { ResendOTPPasswordReset, passwordResetLimitKey } from "./authPasswordReset";

type Send = (params: any, ctx?: unknown) => Promise<void>;
const send = (ResendOTPPasswordReset as any).options.sendVerificationRequest as Send;
const params = (email: string) => ({ identifier: email, token: "12345678", provider: { apiKey: "re_test" } });
const actionCtx = { runMutation: vi.fn(), runQuery: vi.fn() };

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  consumeOrFailOpen.mockReset();
  fetchMock = vi.fn().mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("password reset email throttle", () => {
  it("keys the limit on a hash of the lowercased address", async () => {
    const key = await passwordResetLimitKey(" Person@Example.com ");
    expect(key).toBe(await passwordResetLimitKey("person@example.com"));
    expect(key).toMatch(/^pwreset:[a-f0-9]{64}$/);
    expect(key).not.toContain("person");
  });

  it("sends while under the limit", async () => {
    consumeOrFailOpen.mockResolvedValue({ ok: true, retryAfter: 0 });
    await send(params("person@example.com"), actionCtx);
    expect(consumeOrFailOpen).toHaveBeenCalledWith(actionCtx, "passwordReset", await passwordResetLimitKey("person@example.com"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sends nothing past the limit and returns exactly like a send", async () => {
    consumeOrFailOpen.mockResolvedValue({ ok: false, retryAfter: 60_000 });
    await expect(send(params("person@example.com"), actionCtx)).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("still sends when no action ctx is passed (fail open, logged)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await send(params("person@example.com"));
    expect(consumeOrFailOpen).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});

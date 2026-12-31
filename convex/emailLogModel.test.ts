import { afterEach, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createHmac } from "node:crypto";
import { REMINDERS } from "./accountEventsModel";
import { deliveryOf, emailOutcome, isEmailKind, isFromResend, isWorse, maskSecrets } from "./emailLogModel";
import { sendMail } from "./mail";
import { whyDue, type PersonState } from "./remindersModel";

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === "_generated" ? [] : files(join(dir, e.name))) : /(?<!\.test)\.ts$/.test(e.name) ? [join(dir, e.name)] : []));

describe("the email log", () => {
  it("is the only way out: nothing else calls Resend's send address", () => {
    expect(files(__dirname).filter((f) => readFileSync(f, "utf8").includes("api.resend.com/emails")).map((f) => f.replace(`${__dirname}/`, ""))).toEqual(["mail.ts"]);
  });
  it("names every reminder", () => { for (const r of REMINDERS) expect(isEmailKind(r), r).toBe(true); });
  it("never keeps a code or an unsubscribe token", () => {
    expect(maskSecrets("12345678 is your JobKompass reset code")).toBe("•••••••• is your JobKompass reset code");
    expect(maskSecrets(`Stop: https://s.co/reminders?t=${"a1".repeat(16)}`)).toBe("Stop: https://s.co/reminders?t=••••");
    expect(maskSecrets("In 2026, $12.50")).toBe("In 2026, $12.50");
  });
  it("does not let a late report hide a worse one", () => {
    expect(isWorse("delivered", undefined)).toBe(true);
    expect(isWorse("delivered", "bounced")).toBe(false);
    expect(isWorse("complained", "delivered")).toBe(true);
    expect(deliveryOf("email.opened")).toBeNull();
  });
  it("says what happened", () => {
    expect(emailOutcome({ ok: true })).toEqual({ text: "Sent", bad: false });
    expect(emailOutcome({ ok: false, delivery: "delivered" }).bad).toBe(true);
    expect(emailOutcome({ ok: true, delivery: "bounced" }).bad).toBe(true);
  });
  it("gives a reason for each reminder", () => {
    const now = 100 * 86_400_000, p = { joinedAt: now - 2 * 86_400_000, lastSeenAt: now - 86_400_000 } as PersonState;
    expect(whyDue(p, "no_resume", now)).toBe("Joined 2 days ago and never added a resume.");
    expect(whyDue(p, "quiet", now)).toContain("1 day.");
  });
});

describe("sendMail", () => {
  afterEach(() => vi.unstubAllGlobals());
  const mail = { to: "a@b.co", subject: "12345678 is your code", text: "Use 12345678" }, about = { kind: "reset_code", why: "Asked." } as const;
  const answer = (r: Response) => vi.stubGlobal("fetch", vi.fn(async () => r));

  it("sends the real code and logs it masked", async () => {
    answer(Response.json({ id: "re_1" }));
    const runMutation = vi.fn(async () => null);
    expect(await sendMail({ runMutation } as never, mail, about, "k")).toBe(true);
    expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1].body).toContain("12345678");
    const row = (runMutation.mock.calls as unknown as [unknown, Record<string, unknown>][])[0][1];
    expect(row).toMatchObject({ kind: "reset_code", to: "a@b.co", ok: true, providerId: "re_1" });
    expect(JSON.stringify(row)).not.toContain("12345678");
  });
  it("logs a refused email as not sent", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    answer(new Response("", { status: 422 }));
    const runMutation = vi.fn(async () => null);
    expect(await sendMail({ runMutation } as never, mail, about, "k")).toBe(false);
    expect(runMutation).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ ok: false, httpStatus: 422 }));
  });
  it("counts as sent when Resend's reply cannot be read", async () => {
    answer(new Response("not json", { status: 200 }));
    expect(await sendMail({ runMutation: async () => null } as never, mail, about, "k")).toBe(true);
  });
  it("still counts as sent when the log cannot be written", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    answer(Response.json({ id: "re_1" }));
    expect(await sendMail({ runMutation: async () => { throw new Error("down"); } } as never, mail, about, "k")).toBe(true);
  });
});

describe("reports from Resend", () => {
  const raw = Buffer.from("a-test-secret-of-some-length"), secret = `whsec_${raw.toString("base64")}`, now = 1_800_000_000_000, time = String(now / 1000), body = '{"type":"email.delivered"}';
  const sign = (b: string) => `v1,${createHmac("sha256", raw).update(`msg_1.${time}.${b}`).digest("base64")}`;
  it("accepts a signed one, and nothing else", async () => {
    expect(await isFromResend(secret, { id: "msg_1", time, signature: `v1,AAAA ${sign(body)}` }, body, now)).toBe(true);
    expect(await isFromResend(secret, { id: "msg_1", time, signature: sign(body) }, `${body} `, now)).toBe(false);
    expect(await isFromResend(secret, { id: "msg_1", time, signature: sign(body) }, body, now + 600_000)).toBe(false);
    expect(await isFromResend(secret, { id: "msg_1", time, signature: null }, body, now)).toBe(false);
    expect(await isFromResend("whsec_", { id: "msg_1", time, signature: sign(body) }, body, now)).toBe(false);
  });
});

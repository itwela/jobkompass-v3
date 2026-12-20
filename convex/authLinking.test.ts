import { describe, expect, it } from "vitest";
import { decideLink, takeoverCleanup } from "./authLinking";

describe("decideLink", () => {
  it("signs a known account in as itself", () => {
    expect(decideLink({ existingUserId: "u1", type: "oauth", emailVerified: false, userWithSameEmail: "u2" }))
      .toEqual({ kind: "existing", userId: "u1" });
  });

  it("joins Google to the password account with the same verified email", () => {
    expect(decideLink({ existingUserId: null, type: "oauth", emailVerified: true, userWithSameEmail: "u2" }))
      .toEqual({ kind: "link", userId: "u2" });
  });

  it("refuses Google when Google has not verified the email", () => {
    expect(decideLink({ existingUserId: null, type: "oauth", emailVerified: false, userWithSameEmail: "u2" }))
      .toEqual({ kind: "refuse" });
  });

  it("refuses a password sign-up for an email that already has an account", () => {
    expect(decideLink({ existingUserId: null, type: "credentials", emailVerified: false, userWithSameEmail: "u2" }))
      .toEqual({ kind: "refuse" });
  });

  it("creates a user for a new email", () => {
    expect(decideLink({ existingUserId: null, type: "credentials", emailVerified: false, userWithSameEmail: null }))
      .toEqual({ kind: "create" });
    expect(decideLink({ existingUserId: null, type: "oauth", emailVerified: true, userWithSameEmail: null }))
      .toEqual({ kind: "create" });
  });
});

describe("takeoverCleanup", () => {
  const password = { id: "a1", provider: "password" };
  const google = { id: "a2", provider: "google", emailVerified: "owner@example.com" };

  it("leaves an account with a verified email alone", () => {
    expect(takeoverCleanup({ userEmailVerified: true, email: "owner@example.com", accounts: [password, google] }))
      .toEqual({ removeAccountIds: [], signOutEverywhere: false, revokeKeys: false });
  });

  it("removes an unproven password, signs out every session and revokes keys (pre-hijack)", () => {
    expect(takeoverCleanup({ userEmailVerified: false, email: "Owner@Example.com", accounts: [password] }))
      .toEqual({ removeAccountIds: ["a1"], signOutEverywhere: true, revokeKeys: true });
  });

  it("removes a password proven for a different address", () => {
    const other = { id: "a3", provider: "password", emailVerified: "someone-else@example.com" };
    expect(takeoverCleanup({ userEmailVerified: false, email: "owner@example.com", accounts: [other] }).removeAccountIds)
      .toEqual(["a3"]);
  });

  it("keeps a password the inbox owner set through a reset code, but still signs everything out", () => {
    const proven = { id: "a4", provider: "password", emailVerified: "OWNER@example.com" };
    expect(takeoverCleanup({ userEmailVerified: false, email: "owner@example.com", accounts: [proven, password] }))
      .toEqual({ removeAccountIds: ["a1"], signOutEverywhere: true, revokeKeys: true });
  });

  it("never removes non-password sign-ins", () => {
    expect(takeoverCleanup({ userEmailVerified: false, email: "owner@example.com", accounts: [google] }).removeAccountIds)
      .toEqual([]);
  });
});

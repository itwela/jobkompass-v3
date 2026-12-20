import { afterEach, describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import { customerForCaller, getStripe, hadSubscriptionByEmail, stripeOrError, stripeSearchValue } from "./stripe";

function fakeStripe(opts: {
  retrieve?: Record<string, any>;
  search?: any[] | Error;
  emailCustomers?: any[];
  subsByCustomer?: Record<string, any[]>;
}) {
  const created: any[] = [];
  const stripe = {
    customers: {
      retrieve: vi.fn(async (id: string) => opts.retrieve?.[id] ?? { id, deleted: true }),
      search: vi.fn(async () => {
        if (opts.search instanceof Error) throw opts.search;
        return { data: opts.search ?? [] };
      }),
      list: vi.fn(async () => ({ data: opts.emailCustomers ?? [] })),
      create: vi.fn(async (params: any) => {
        const c = { id: `cus_new${created.length}`, ...params };
        created.push(c);
        return c;
      }),
    },
    subscriptions: {
      list: vi.fn(async ({ customer }: { customer: string }) => ({ data: opts.subsByCustomer?.[customer] ?? [] })),
    },
  };
  return { stripe: stripe as unknown as Stripe, raw: stripe, created };
}

const caller = { userId: "user_me", email: "me@example.com", customerId: undefined as string | undefined };

describe("customerForCaller", () => {
  it("uses the customer on the person's own subscription row", async () => {
    const { stripe, raw } = fakeStripe({ retrieve: { cus_row: { id: "cus_row" } } });
    expect((await customerForCaller(stripe, { ...caller, customerId: "cus_row" }))?.id).toBe("cus_row");
    expect(raw.customers.search).not.toHaveBeenCalled();
    expect(raw.customers.list).not.toHaveBeenCalled();
  });

  it("uses a customer tagged with this user id", async () => {
    const { stripe, raw } = fakeStripe({ search: [{ id: "cus_tagged", metadata: { userId: "user_me" } }] });
    expect((await customerForCaller(stripe, caller))?.id).toBe("cus_tagged");
    expect(raw.customers.search).toHaveBeenCalledWith(expect.objectContaining({ query: "metadata['userId']:'user_me'" }));
    expect(raw.customers.create).not.toHaveBeenCalled();
  });

  it("never picks a customer by email: someone else's customer with my address is ignored", async () => {
    const { stripe, raw, created } = fakeStripe({
      search: [{ id: "cus_other", metadata: { userId: "user_someone_else" } }],
      emailCustomers: [{ id: "cus_other", email: "me@example.com", metadata: { userId: "user_someone_else" } }],
    });
    const customer = await customerForCaller(stripe, caller);
    expect(customer?.id).toBe("cus_new0");
    expect(created[0]).toMatchObject({ email: "me@example.com", metadata: { userId: "user_me" } });
    expect(raw.customers.list).not.toHaveBeenCalled();
  });

  it("creates a tagged customer when the row's customer was deleted in Stripe", async () => {
    const { stripe, created } = fakeStripe({});
    expect((await customerForCaller(stripe, { ...caller, customerId: "cus_gone" }))?.id).toBe("cus_new0");
    expect(created[0].metadata).toEqual({ userId: "user_me" });
  });

  it("creates a tagged customer when search fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { stripe, created } = fakeStripe({ search: new Error("search unavailable") });
    expect((await customerForCaller(stripe, caller))?.id).toBe("cus_new0");
    expect(created[0].metadata).toEqual({ userId: "user_me" });
    error.mockRestore();
  });

  it("returns null when there is no customer and no email to create one with", async () => {
    const { stripe } = fakeStripe({});
    expect(await customerForCaller(stripe, { ...caller, email: undefined })).toBeNull();
  });
});

describe("hadSubscriptionByEmail", () => {
  it("is true when another customer with this address had a subscription (no repeat trial)", async () => {
    const { stripe } = fakeStripe({ emailCustomers: [{ id: "cus_old" }], subsByCustomer: { cus_old: [{ id: "sub_1" }] } });
    expect(await hadSubscriptionByEmail(stripe, "me@example.com", "cus_new0")).toBe(true);
  });

  it("is false otherwise", async () => {
    const { stripe } = fakeStripe({ emailCustomers: [{ id: "cus_new0" }], subsByCustomer: { cus_new0: [{ id: "sub_1" }] } });
    expect(await hadSubscriptionByEmail(stripe, "me@example.com", "cus_new0")).toBe(false);
    expect(await hadSubscriptionByEmail(stripe, undefined, "cus_new0")).toBe(false);
  });
});

describe("no fallback Stripe keys", () => {
  const saved = process.env.STRIPE_SECRET_KEY;
  afterEach(() => {
    if (saved === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = saved;
  });

  it("has no client and answers 500 when STRIPE_SECRET_KEY is unset", async () => {
    delete process.env.STRIPE_SECRET_KEY;
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(getStripe()).toBeNull();
    const result = stripeOrError("test");
    expect(result.stripe).toBeUndefined();
    expect(result.error?.status).toBe(500);
    error.mockRestore();
  });

  it("escapes search values", () => {
    expect(stripeSearchValue("a'b\\c")).toBe("a\\'b\\\\c");
  });
});

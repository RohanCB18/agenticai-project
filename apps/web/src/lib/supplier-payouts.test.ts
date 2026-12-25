import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cancelLink, getLink, paidOnLinkOrders } from "./cashfree";
import { type createTransfer, getTransfer, type Transfer } from "./cashfree-payouts";
import { notifyOwner } from "./payments";
import { checkTransfer, closeSupplierPages, linkOutcome, maskedAccount, payoutNotice, reconcilePayouts, sendFromBalance, settleSupplierLink, watchPayouts, whyNotPaid } from "./supplier-payouts";

vi.mock("./cashfree", async (original) => ({
  ...(await original<typeof import("./cashfree")>()),
  cancelLink: vi.fn(async () => ({})),
  getLink: vi.fn(),
  paidOnLinkOrders: vi.fn(),
}));
vi.mock("./cashfree-payouts", async (original) => ({
  ...(await original<typeof import("./cashfree-payouts")>()),
  getTransfer: vi.fn(),
}));
vi.mock("./payments", () => ({ notifyOwner: vi.fn(async () => {}) }));

type Row = { merchant_id: string; supplier_id?: string; transfer_id: string; provider: string; status: string; amount_paise: number; created_at: string; status_code?: string | null; status_description?: string | null };

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

/** supplier_payouts and settle_supplier_payout, enough for the status checks. */
function fakeDb(payouts: Row[]) {
  const from = () => {
    const filters: ((row: Row) => boolean)[] = [];
    const q = {
      select: () => q,
      eq: (key: keyof Row, value: unknown) => (filters.push((r) => r[key] === value), q),
      gte: (key: keyof Row, value: string) => (filters.push((r) => String(r[key]) >= value), q),
      order: () => q,
      limit: () => q,
      maybeSingle: async () => ({ data: payouts.find((r) => filters.every((f) => f(r))) ?? null, error: null }),
      then: (resolve: (result: { data: Row[]; error: null }) => void) => resolve({ data: payouts.filter((r) => filters.every((f) => f(r))), error: null }),
    };
    return q;
  };
  const rpc = async (_name: string, args: { p_transfer_id: string; p_status: string; p_status_code: string | null; p_status_description: string | null }) => {
    const row = payouts.find((p) => p.transfer_id === args.p_transfer_id)!;
    const changed = (row.status === "pending" && args.p_status !== "pending") || (row.status === "success" && args.p_status === "reversed");
    if (changed) Object.assign(row, { status: args.p_status, status_code: args.p_status_code, status_description: args.p_status_description });
    return { data: [{ merchant_id: row.merchant_id, supplier_id: "sup_1", supplier_name: "SHARMA TRADERS", amount_paise: row.amount_paise, status: row.status, changed }], error: null };
  };
  return { from, rpc } as unknown as SupabaseClient;
}

let payouts: Row[];
let db: SupabaseClient;

beforeEach(() => {
  vi.clearAllMocks();
  payouts = [{ merchant_id: "m1", transfer_id: "munshi_link1", provider: "easy_split", status: "pending", amount_paise: 10000, created_at: minutesAgo(2) }];
  db = fakeDb(payouts);
});

describe("closeSupplierPages", () => {
  const page = (id: string, amount_paise: number, over: Partial<Row> = {}): Row => ({ merchant_id: "m1", supplier_id: "sup_1", transfer_id: id, provider: "easy_split", status: "pending", amount_paise, created_at: minutesAgo(5), ...over });

  it("cancels the page paid another way at Cashfree, and leaves the others and transfers alone", async () => {
    payouts = [page("p1", 146200), page("p2", 90000), page("t1", 146200, { provider: "payouts" }), page("x1", 146200, { supplier_id: "sup_2" })];
    db = fakeDb(payouts);
    expect(await closeSupplierPages(db, "m1", "sup_1", [146200])).toEqual([146200]);
    expect(vi.mocked(cancelLink).mock.calls).toEqual([["p1"]]);
    expect(payouts.map((p) => p.status)).toEqual(["failed", "pending", "pending", "pending"]);
    // The owner heard it in the reply, and Cashfree's own report of it says nothing new.
    expect(await settleSupplierLink(db, "p1", "cancelled", 0)).toBe(true);
    expect(notifyOwner).not.toHaveBeenCalled();
  });

  it("leaves a page Cashfree won't cancel as it is: it may have just been paid", async () => {
    vi.mocked(cancelLink).mockRejectedValueOnce(new Error("Cashfree cancel link failed (400): link_not_active"));
    payouts = [page("p1", 146200)];
    expect(await closeSupplierPages(fakeDb(payouts), "m1", "sup_1", [146200])).toEqual([]);
    expect(payouts[0]!.status).toBe("pending");
  });
});

describe("linkOutcome", () => {
  it("counts a link paid in full as a payment, and an unpaid lapsed one as not made", () => {
    expect(linkOutcome("l", "paid", 10000, 10000)).toMatchObject({ status: "success" });
    // Cashfree warns a link can stay EXPIRED after a payment: the orders say what was paid.
    expect(linkOutcome("l", "expired", 10000, 10000)).toMatchObject({ status: "success" });
    expect(linkOutcome("l", "expired", 0, 10000)).toMatchObject({ status: "failed", description: "the payment page expired unpaid" });
    expect(linkOutcome("l", "cancelled", 0, 10000)).toMatchObject({ status: "failed", description: "the payment page was cancelled" });
    expect(linkOutcome("l", "active", 0, 10000)).toBeNull();
  });
});

describe("the Cashfree webhook for a supplier's link", () => {
  it("records the payment and tells the owner, once", async () => {
    expect(await settleSupplierLink(db, "munshi_link1", "paid", 10000)).toBe(true);
    expect(await settleSupplierLink(db, "munshi_link1", "paid", 10000)).toBe(true);
    expect(payouts[0]!.status).toBe("success");
    expect(notifyOwner).toHaveBeenCalledTimes(1);
    expect(notifyOwner).toHaveBeenCalledWith(db, "m1", "✅ Paid SHARMA TRADERS ₹100. Cashfree sends it to their account at its next settlement.");
  });

  it("leaves customers' links to the customer payments code", async () => {
    expect(await settleSupplierLink(db, "munshi_customer_link", "paid", 45000)).toBe(false);
    expect(notifyOwner).not.toHaveBeenCalled();
  });
});

describe("reconcilePayouts", () => {
  it("records a link paid without its webhook arriving", async () => {
    vi.mocked(getLink).mockResolvedValue({ link_status: "PAID", link_amount_paid: 100 });
    vi.mocked(paidOnLinkOrders).mockResolvedValue(10000);
    expect(await reconcilePayouts(db, "m1")).toBe(0);
    expect(payouts[0]!.status).toBe("success");
    expect(notifyOwner).toHaveBeenCalledWith(db, "m1", expect.stringContaining("✅ Paid SHARMA TRADERS ₹100"));
  });

  it("says a page that expired unpaid wasn't a payment", async () => {
    vi.mocked(getLink).mockResolvedValue({ link_status: "EXPIRED", link_amount_paid: 0 });
    vi.mocked(paidOnLinkOrders).mockResolvedValue(0);
    await reconcilePayouts(db, "m1");
    expect(payouts[0]).toMatchObject({ status: "failed", status_description: "the payment page expired unpaid" });
    expect(notifyOwner).toHaveBeenCalledWith(db, "m1", "❌ The ₹100 payment to SHARMA TRADERS wasn't made (the payment page expired unpaid). Nothing was paid.");
  });

  it("leaves a page still waiting for the owner, or one Cashfree couldn't answer about", async () => {
    vi.mocked(getLink).mockResolvedValue({ link_status: "ACTIVE", link_amount_paid: 0 });
    vi.mocked(paidOnLinkOrders).mockResolvedValue(0);
    expect(await reconcilePayouts(db, "m1")).toBe(1);
    const quiet = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.mocked(getLink).mockRejectedValue(new Error("Cashfree get link didn't answer within 15 s"));
    expect(await reconcilePayouts(db, "m1")).toBe(1);
    quiet.mockRestore();
    expect(payouts[0]!.status).toBe("pending");
    expect(notifyOwner).not.toHaveBeenCalled();
  });

  it("calls a page Cashfree never heard of not made, but only once it has had time", async () => {
    vi.mocked(getLink).mockRejectedValue(new Error("Cashfree get link failed (404): link not found"));
    vi.mocked(paidOnLinkOrders).mockResolvedValue(0);
    expect(await reconcilePayouts(db, "m1")).toBe(1);
    payouts[0]!.created_at = minutesAgo(30);
    expect(await reconcilePayouts(db, "m1")).toBe(0);
    expect(payouts[0]!.status).toBe("failed");
  });

  it("only asks about this shop's payments still waiting, each the way it was made", async () => {
    payouts.push({ merchant_id: "m2", transfer_id: "munshi_other", provider: "easy_split", status: "pending", amount_paise: 100, created_at: minutesAgo(1) });
    payouts.push({ merchant_id: "m1", transfer_id: "munshi_done", provider: "easy_split", status: "success", amount_paise: 100, created_at: minutesAgo(1) });
    payouts.push({ merchant_id: "m1", transfer_id: "munshi_xfer", provider: "payouts", status: "pending", amount_paise: 100, created_at: minutesAgo(1) });
    vi.mocked(getLink).mockResolvedValue({ link_status: "ACTIVE", link_amount_paid: 0 });
    vi.mocked(paidOnLinkOrders).mockResolvedValue(0);
    vi.mocked(getTransfer).mockResolvedValue(transfer("RECEIVED"));
    expect(await reconcilePayouts(db, "m1")).toBe(2);
    expect(vi.mocked(getLink).mock.calls.map(([id]) => id)).toEqual(["munshi_link1"]);
    expect(vi.mocked(getTransfer).mock.calls.map(([id]) => id)).toEqual(["munshi_xfer"]);
  });

  it("records a transfer from the balance that Cashfree finished, and tells the owner", async () => {
    payouts[0] = { merchant_id: "m1", transfer_id: "munshi_xfer", provider: "payouts", status: "pending", amount_paise: 10000, created_at: minutesAgo(1) };
    vi.mocked(getTransfer).mockResolvedValue({ ...transfer("SUCCESS"), transfer_utr: "UTR77" });
    expect(await reconcilePayouts(db, "m1")).toBe(0);
    expect(payouts[0]!.status).toBe("success");
    expect(notifyOwner).toHaveBeenCalledWith(db, "m1", "✅ Paid SHARMA TRADERS ₹100 from your Cashfree balance. UTR UTR77.");
  });
});

const transfer = (status: string, over: Partial<Transfer> = {}): Transfer => ({ transfer_id: "munshi_xfer", cf_transfer_id: 1, status, ...over });

describe("paying from the balance", () => {
  const input = { transferId: "munshi_xfer", amountPaise: 10000, beneficiaryId: "munshi_ben", mode: "upi" as const, remarks: "Munshi" };
  const sleep = async () => {};

  it("waits a few seconds for Cashfree to finish, and reports what it said", async () => {
    const create = vi.fn(async () => transfer("RECEIVED"));
    const get = vi.fn().mockResolvedValueOnce(transfer("PENDING")).mockResolvedValueOnce({ ...transfer("SUCCESS"), transfer_utr: "UTR1" });
    expect(await sendFromBalance(input, { create, get, sleep })).toMatchObject({ transferId: "munshi_xfer", status: "success", utr: "UTR1" });
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("says why a rejected transfer wasn't made, in words the owner can act on", async () => {
    const create = vi.fn(async () => transfer("RECEIVED"));
    const get = vi.fn(async () => transfer("REJECTED", { status_code: "ERROR_SELECTING_FUND_SOURCE", status_description: "Error selecting fund source" }));
    const event = await sendFromBalance(input, { create, get, sleep });
    expect(event.status).toBe("failed");
    expect(whyNotPaid(event)).toContain("the Payouts keys must come from the account that holds the wallet");
  });

  it("counts a transfer Cashfree refused outright as not made", async () => {
    const create = vi.fn(async () => {
      throw new Error('Cashfree Payouts transfer failed (422): {"type":"invalid_request_error","code":"insufficient_balance","message":"Not enough balance"}');
    });
    const get = vi.fn();
    const event = await sendFromBalance(input, { create, get, sleep });
    expect(event).toMatchObject({ status: "failed", statusCode: "INSUFFICIENT_BALANCE", description: "Not enough balance" });
    expect(whyNotPaid(event)).toBe("not enough money in your Cashfree Payouts balance");
    expect(get).not.toHaveBeenCalled();
  });

  it("never calls a transfer failed when its answer was lost: it may have been made", async () => {
    const lost = vi.fn(async () => {
      throw new Error("Cashfree Payouts transfer didn't answer within 15 s");
    });
    // Cashfree has it after all.
    expect(await sendFromBalance(input, { create: lost, get: vi.fn(async () => transfer("SUCCESS")), sleep })).toMatchObject({ status: "success" });
    // Cashfree can't say either: still pending, so nothing pays it a second time.
    const down = vi.fn(async () => {
      throw new Error("Cashfree Payouts transfer status failed (503): unavailable");
    });
    lost.mockClear();
    expect(await sendFromBalance(input, { create: lost, get: down, sleep })).toMatchObject({ status: "pending" });
    expect(lost).toHaveBeenCalledTimes(1);
  });

  describe("when Cashfree never got the transfer", () => {
    const unknown = async () => {
      throw new Error("Cashfree Payouts transfer status failed (404): transfer not found");
    };
    const down = (status = 500) => new Error(`Cashfree Payouts transfer failed (${status}): {"code":"internal_server_error","message":"Error at cashfree's server"}`);

    it("sends it again, with the same id, so the owner still has nothing to do", async () => {
      const create = vi.fn<(sent: Parameters<typeof createTransfer>[0]) => Promise<Transfer>>().mockRejectedValueOnce(down()).mockRejectedValueOnce(down(429)).mockResolvedValueOnce(transfer("SUCCESS"));
      const waits: number[] = [];
      expect(await sendFromBalance(input, { create, get: unknown, sleep: async (ms) => void waits.push(ms) })).toMatchObject({ status: "success" });
      expect(create.mock.calls.map(([sent]) => sent.transferId)).toEqual(["munshi_xfer", "munshi_xfer", "munshi_xfer"]);
      expect(waits).toEqual([1_000, 3_000]);
    });

    it("gives up after three tries, and says so", async () => {
      const create = vi.fn(async () => Promise.reject(down()));
      const event = await sendFromBalance(input, { create, get: unknown, sleep });
      expect(event).toMatchObject({ status: "failed", description: "Cashfree's payout service had a problem, 3 tries" });
      expect(create).toHaveBeenCalledTimes(3);
    });

    it("goes by the first try when that had got through after all", async () => {
      const repeated = transfer("REJECTED", { status_code: "DUPLICATE_TRANSFER" });
      const create = vi.fn().mockRejectedValueOnce(down()).mockResolvedValue(repeated);
      const late = vi.fn().mockImplementationOnce(unknown).mockResolvedValue(transfer("SUCCESS"));
      expect(await sendFromBalance(input, { create, get: late, sleep })).toMatchObject({ status: "success" });
      // Nothing says how the first one went: it may have paid, so it isn't called failed.
      for (const get of [unknown, async () => repeated]) {
        const again = vi.fn().mockRejectedValueOnce(down()).mockResolvedValue(repeated);
        const first = vi.fn().mockImplementationOnce(unknown).mockImplementation(get);
        expect(await sendFromBalance(input, { create: again, get: first, sleep })).toMatchObject({ status: "pending" });
      }
    });
  });

  it("stops waiting after a few seconds and leaves it pending", async () => {
    const get = vi.fn(async () => transfer("PENDING"));
    expect(await sendFromBalance(input, { create: vi.fn(async () => transfer("RECEIVED")), get, sleep, waitMs: 6_000, everyMs: 2_000 })).toMatchObject({ status: "pending" });
    expect(get).toHaveBeenCalledTimes(3);
  });
});

describe("checkTransfer, for a webhook whose signature didn't match", () => {
  const paying = (status: string) => {
    payouts.push({ merchant_id: "m1", transfer_id: "munshi_xfer", provider: "payouts", status, amount_paise: 576240, created_at: minutesAgo(1) });
    return payouts.at(-1)!;
  };

  it("records what Cashfree itself says, and tells the owner once", async () => {
    const row = paying("pending");
    vi.mocked(getTransfer).mockResolvedValue({ ...transfer("SUCCESS"), transfer_utr: "UTR9" });
    expect(await checkTransfer(db, "munshi_xfer")).toBe(true);
    expect(await checkTransfer(db, "munshi_xfer")).toBe(true); // Cashfree repeats webhooks
    expect(row.status).toBe("success");
    expect(vi.mocked(notifyOwner).mock.calls.map(([, , notice]) => notice)).toEqual(["✅ Paid SHARMA TRADERS ₹5,762.40 from your Cashfree balance. UTR UTR9."]);
  });

  it("notices a payment the bank sent back after it had gone through", async () => {
    const row = paying("success");
    vi.mocked(getTransfer).mockResolvedValue(transfer("REVERSED"));
    await checkTransfer(db, "munshi_xfer");
    expect(row.status).toBe("reversed");
    expect(vi.mocked(notifyOwner).mock.calls[0]![2]).toContain("sent back the ₹5,762.40 payment");
  });

  it("changes nothing on a forged one: Cashfree says it is still on its way, or it isn't Munshi's", async () => {
    const row = paying("pending");
    vi.mocked(getTransfer).mockResolvedValue(transfer("PENDING"));
    expect(await checkTransfer(db, "munshi_xfer")).toBe(true);
    expect(row.status).toBe("pending");
    vi.mocked(getTransfer).mockClear();
    expect(await checkTransfer(db, "someone_elses")).toBe(false);
    expect(await checkTransfer(db, "munshi_link1")).toBe(false); // a payment page, not a transfer
    expect(getTransfer).not.toHaveBeenCalled();
    expect(notifyOwner).not.toHaveBeenCalled();
  });

  it("fails when Cashfree can't be asked, so the webhook is sent again", async () => {
    const row = paying("pending");
    vi.mocked(getTransfer).mockRejectedValue(new Error("Cashfree Payouts transfer status didn't answer within 15 s"));
    await expect(checkTransfer(db, "munshi_xfer")).rejects.toThrow("didn't answer");
    expect(row.status).toBe("pending");
  });
});

describe("watchPayouts", () => {
  it("is one quick read when nothing is on its way", async () => {
    const sleep = vi.fn(async () => {});
    expect(await watchPayouts(db, "m1", { forMs: 30_000, sleep })).toBe(true);
    expect(sleep).not.toHaveBeenCalled();
    expect(getLink).not.toHaveBeenCalled(); // a page waiting for the owner isn't watched
  });

  it("checks a transfer from the balance until Cashfree says how it ended", async () => {
    payouts.push({ merchant_id: "m1", transfer_id: "munshi_xfer", provider: "payouts", status: "pending", amount_paise: 10000, created_at: minutesAgo(0) });
    vi.mocked(getTransfer).mockResolvedValueOnce(transfer("PENDING")).mockResolvedValueOnce(transfer("SUCCESS"));
    const sleep = vi.fn(async () => {});
    expect(await watchPayouts(db, "m1", { forMs: 30_000, sleep })).toBe(true);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(notifyOwner).toHaveBeenCalledWith(db, "m1", expect.stringContaining("from your Cashfree balance"));
  });

  it("gives up when the time is up", async () => {
    payouts.push({ merchant_id: "m1", transfer_id: "munshi_xfer", provider: "payouts", status: "pending", amount_paise: 10000, created_at: minutesAgo(0) });
    vi.mocked(getTransfer).mockResolvedValue(transfer("PENDING"));
    const sleep = vi.fn(async () => {});
    expect(await watchPayouts(db, "m1", { forMs: 8_000, everyMs: 4_000, sleep })).toBe(false);
    expect(sleep).toHaveBeenCalledTimes(2);
  });
});

describe("what the owner sees", () => {
  it("masks where the money goes", () => {
    expect(maskedAccount({ payout_vpa: "sharmatraders@okhdfc", payout_account_last4: null })).toBe("UPI sh•••@okhdfc");
    expect(maskedAccount({ payout_vpa: null, payout_account_last4: "1191" })).toBe("bank ••••1191");
  });

  it("says nothing while the owner hasn't paid yet", () => {
    expect(payoutNotice({ supplier_name: "Sharma Traders", amount_paise: 10000, status: "pending" }, { utr: null, description: null }, "easy_split")).toBeNull();
  });
});

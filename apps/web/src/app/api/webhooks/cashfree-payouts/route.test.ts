import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { notifyOwner } from "@/lib/payments";
import { POST } from "./route";

vi.mock("next/server", () => ({ after: (task: () => unknown) => void task() }));
vi.mock("@/lib/payments", () => ({ notifyOwner: vi.fn(async () => {}) }));

// One transfer of Munshi's, as the database holds it, and what Cashfree answers when asked about it.
let payout: { transfer_id: string; status: string };
let cashfree: { status: number; body: object };
const settle = vi.fn();
const asked = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const wanted: Record<string, unknown> = {};
      const q = { select: () => q, eq: (key: string, value: unknown) => ((wanted[key] = value), q), maybeSingle: async () => ({ data: wanted.transfer_id === payout.transfer_id ? { status: payout.status } : null, error: null }) };
      return q;
    },
    rpc: async (_name: string, args: { p_status: string }) => {
      settle(args.p_status);
      const changed = payout.status === "pending" || (payout.status === "success" && args.p_status === "reversed");
      if (changed) payout.status = args.p_status;
      return { data: [{ merchant_id: "m1", supplier_id: "s1", supplier_name: "SHARMA TRADERS", amount_paise: 576240, status: payout.status, changed }], error: null };
    },
  }),
}));

const update = (transferId: string, status: string) => JSON.stringify({ type: `TRANSFER_${status}`, event_time: "2026-12-23T15:17:41", data: { transfer_id: transferId, status, transfer_utr: "FROM-WEBHOOK" } });
const send = (raw: string, secret: string) =>
  POST(
    new Request("https://munshi.test/api/webhooks/cashfree-payouts", {
      method: "POST",
      body: raw,
      headers: { "x-webhook-timestamp": "1798019260", "x-webhook-signature": createHmac("sha256", secret).update(`1798019260${raw}`).digest("base64"), "x-webhook-version": "2024-01-01" },
    }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubEnv("CASHFREE_PAYOUT_CLIENT_ID", "id");
  vi.stubEnv("CASHFREE_PAYOUT_CLIENT_SECRET", "munshis-secret");
  payout = { transfer_id: "munshi_1", status: "pending" };
  cashfree = { status: 200, body: { transfer_id: "munshi_1", status: "SUCCESS", transfer_utr: "FROM-CASHFREE" } };
  vi.stubGlobal("fetch", async (url: string) => {
    asked(url);
    return new Response(JSON.stringify(cashfree.body), { status: cashfree.status });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Cashfree's payout updates", () => {
  it("records one signed with Munshi's own key, without asking Cashfree again", async () => {
    expect((await send(update("munshi_1", "SUCCESS"), "munshis-secret")).status).toBe(200);
    expect(payout.status).toBe("success");
    expect(asked).not.toHaveBeenCalled();
  });

  it("on one signed with the account's older key, records Cashfree's own answer", async () => {
    expect((await send(update("munshi_1", "SUCCESS"), "the-older-secret")).status).toBe(200);
    expect(asked).toHaveBeenCalledWith("https://sandbox.cashfree.com/payout/transfers?transfer_id=munshi_1");
    expect(payout.status).toBe("success");
    expect(vi.mocked(notifyOwner).mock.calls[0]![2]).toBe("✅ Paid SHARMA TRADERS ₹5,762.40 from your Cashfree balance. UTR FROM-CASHFREE.");
  });

  it("doesn't believe a forged one", async () => {
    payout.status = "success";
    expect((await send(update("munshi_1", "REVERSED"), "a-guess")).status).toBe(200);
    expect(payout.status).toBe("success"); // Cashfree still says it went through
    expect((await send(update("munshi_2", "SUCCESS"), "a-guess")).status).toBe(401); // not Munshi's transfer
    expect(settle.mock.calls).toEqual([["success"]]);
    expect(notifyOwner).not.toHaveBeenCalled();
  });

  it("isn't acknowledged when Cashfree can't be asked, so that it comes again", async () => {
    cashfree = { status: 503, body: { message: "down" } };
    await expect(send(update("munshi_1", "SUCCESS"), "the-older-secret")).rejects.toThrow("503");
    expect(payout.status).toBe("pending");
  });
});

import { constants, createHmac, generateKeyPairSync, privateDecrypt } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bodySignatureValid, createTransfer, parsePayoutEvent, payoutDelivery, payoutSignature, payoutStatus, refusedShape, verifyPayoutWebhook } from "./cashfree-payouts";
import { payoutNotice } from "./supplier-payouts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Cashfree Payouts signature", () => {
  it("encrypts clientId.unixSeconds with the public key (RSA OAEP, SHA-1)", () => {
    const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const signature = payoutSignature("CF123", publicKey.export({ type: "spki", format: "pem" }).toString(), new Date("2026-11-17T10:00:00Z"));
    const plain = privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha1" }, Buffer.from(signature, "base64")).toString();
    expect(plain).toBe(`CF123.${Date.parse("2026-11-17T10:00:00Z") / 1000}`);
  });

  it("signs every call when a public key is set, with a time limit", async () => {
    const { publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    vi.stubEnv("CASHFREE_PAYOUT_CLIENT_ID", "CF123");
    vi.stubEnv("CASHFREE_PAYOUT_CLIENT_SECRET", "secret");
    // As stored in an env var: one line, with the newlines escaped.
    vi.stubEnv("CASHFREE_PAYOUT_PUBLIC_KEY", publicKey.export({ type: "spki", format: "pem" }).toString().replace(/\n/g, "\\n"));
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return Response.json({ transfer_id: "munshi_1", status: "RECEIVED" });
      }),
    );

    await createTransfer({ transferId: "munshi_1", amountPaise: 420000, beneficiaryId: "munshi_b", mode: "upi", remarks: "Payment from Munshi!" });

    const headers = new Headers(calls[0]!.init.headers);
    expect(calls[0]!.url).toBe("https://sandbox.cashfree.com/payout/transfers");
    expect(headers.get("x-api-version")).toBe("2024-01-01");
    expect(headers.get("x-cf-signature")).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(calls[0]!.init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({
      transfer_id: "munshi_1",
      transfer_amount: 4200,
      transfer_currency: "INR",
      transfer_mode: "upi",
      beneficiary_details: { beneficiary_id: "munshi_b" },
      transfer_remarks: "Payment from Munshi ",
    });
  });
});

describe("Cashfree Payouts webhooks", () => {
  const body = (type: string, status: string, extra: object = {}) =>
    JSON.stringify({ type, event_time: "2026-11-17T10:00:00", data: { transfer_id: "munshi_1", cf_transfer_id: 12345, status, status_code: "COMPLETED", ...extra } });

  it("reads success, failure, reversal and rejection, and ignores the rest", () => {
    expect(parsePayoutEvent(body("TRANSFER_ACKNOWLEDGED", "SUCCESS", { transfer_utr: "UTR1" }))).toEqual({
      transferId: "munshi_1",
      cfTransferId: "12345",
      status: "success",
      statusCode: "COMPLETED",
      description: null,
      utr: "UTR1",
    });
    expect(parsePayoutEvent(body("TRANSFER_FAILED", "FAILED"))?.status).toBe("failed");
    expect(parsePayoutEvent(body("TRANSFER_REJECTED", "REJECTED"))?.status).toBe("failed");
    expect(parsePayoutEvent(body("TRANSFER_REVERSED", "REVERSED"))?.status).toBe("reversed");
    expect(parsePayoutEvent(JSON.stringify({ type: "LOW_BALANCE_ALERT", data: {} }))).toBeNull();
    expect(payoutStatus("RECEIVED")).toBe("pending");
  });

  it("checks the signature with the Payouts client secret", () => {
    vi.stubEnv("CASHFREE_PAYOUT_CLIENT_SECRET", "payout-secret");
    const raw = body("TRANSFER_SUCCESS", "SUCCESS");
    const signature = createHmac("sha256", "payout-secret").update(`1731830400${raw}`).digest("base64");
    expect(verifyPayoutWebhook(raw, "1731830400", signature)).toBe(true);
    expect(verifyPayoutWebhook(raw.replace("munshi_1", "munshi_2"), "1731830400", signature)).toBe(false);
    vi.stubEnv("CASHFREE_PAYOUT_CLIENT_SECRET", "");
    expect(verifyPayoutWebhook(raw, "1731830400", signature)).toBe(false);
  });

  it("acts only on signed transfer updates, and acknowledges the dashboard's test", () => {
    // Live, "Test & Add Webhook" failed with 401: its LOW_BALANCE_ALERT carries the signature in the body.
    vi.stubEnv("CASHFREE_PAYOUT_CLIENT_SECRET", "payout-secret");
    const test = JSON.stringify({ type: "LOW_BALANCE_ALERT", event_time: "2026-11-23T21:49:00", data: { current_balance: "8.53", fundsource_id: "x" } });
    expect(payoutDelivery(test, null, null)).toEqual({ kind: "ignore" });
    expect(payoutDelivery("signature=abc&type=LOW_BALANCE_ALERT", null, null)).toEqual({ kind: "ignore" });

    const transfer = body("TRANSFER_SUCCESS", "SUCCESS");
    const signature = createHmac("sha256", "payout-secret").update(`1731830400${transfer}`).digest("base64");
    expect(payoutDelivery(transfer, "1731830400", signature)).toMatchObject({ kind: "event", event: { transferId: "munshi_1", status: "success" } });
    // A transfer update without a valid signature never touches the books.
    expect(payoutDelivery(transfer, null, null)).toEqual({ kind: "reject" });
    expect(payoutDelivery(transfer, "1731830400", "forged")).toEqual({ kind: "reject" });
  });
});

describe("what the owner sees", () => {
  it("says when a payment from the balance landed, failed or came back, and nothing while on its way", () => {
    const base = { supplier_name: "Sharma Traders", amount_paise: 420000 };
    expect(payoutNotice({ ...base, status: "success" }, { utr: "UTR1", description: null }, "payouts")).toBe("✅ Paid Sharma Traders ₹4,200 from your Cashfree balance. UTR UTR1.");
    const failed = payoutNotice({ ...base, status: "failed" }, { utr: null, description: "Invalid account" }, "payouts");
    expect(failed).toContain("failed (Invalid account). Nothing was paid; the money stays in your Cashfree balance.");
    expect(failed).toContain('Say "Sharma Traders ko payment kar do" to pay with a payment page instead.');
    // Cashfree's code for something the owner must fix, in words they can act on. Live, keys made
    // in another Cashfree account than the wallet's got every transfer rejected with this.
    expect(payoutNotice({ ...base, status: "failed" }, { utr: null, description: "Error selecting fund source", statusCode: "ERROR_SELECTING_FUND_SOURCE" }, "payouts")).toContain(
      "the Payouts keys must come from the account that holds the wallet",
    );
    expect(payoutNotice({ ...base, status: "reversed" }, { utr: null, description: null }, "payouts")).toContain("it is back in your Cashfree balance");
    expect(payoutNotice({ ...base, status: "pending" }, { utr: null, description: null }, "payouts")).toBeNull();
  });
});


describe("a Payouts webhook signed in the body", () => {
  it("is accepted with the right secret, and refused when anything changed", () => {
    const fields = { event: "TRANSFER_SUCCESS", transferId: "munshi_1", utr: "1795750630696151", eventTime: "2026-11-28 12:01:30" };
    const joined = Object.keys(fields).sort().map((k) => fields[k as keyof typeof fields]).join("");
    const signature = createHmac("sha256", "payout-secret").update(joined).digest("base64");
    const raw = JSON.stringify({ ...fields, signature });
    expect(bodySignatureValid(raw, "payout-secret")).toBe(true);
    expect(bodySignatureValid(raw.replace("munshi_1", "munshi_2"), "payout-secret")).toBe(false);
    expect(bodySignatureValid(raw, "another-secret")).toBe(false);
    expect(bodySignatureValid(JSON.stringify(fields), "payout-secret")).toBe(false);
  });

  it("is described in the logs by its shape, never its values", () => {
    const headers = new Headers({ "x-webhook-timestamp": "1", "x-webhook-version": "2025-01-01" });
    const shape = refusedShape('{"type":"TRANSFER_SUCCESS","data":{"utr":"1795"},"signature":"secret-ish"}', headers);
    expect(shape).toBe("type TRANSFER_SUCCESS; headers: timestamp yes, signature no, version 2025-01-01; body fields: data,signature,type");
    expect(shape).not.toContain("1795");
  });
});

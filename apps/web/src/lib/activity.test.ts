import { describe, expect, it } from "vitest";
import { describeActivity } from "./activity";

const row = (action: string, details: Record<string, unknown>, actor = "khata-agent") => ({ id: 1, actor, action, details, created_at: "2026-12-05T06:00:00Z" });

describe("describeActivity", () => {
  it("names who did it and the amount in rupees", () => {
    const a = describeActivity(row("payment_link_sent", { customerId: "c1", amountPaise: 45000 }), (id) => (id === "c1" ? "Ramesh" : undefined));
    expect(a.actor).toBe("Munshi");
    expect(a.title).toBe("sent a payment link for ₹450");
    expect(a.meta).toBe("to Ramesh");
  });

  it("shows cash given to a supplier as cash, not as a payment Munshi made", () => {
    const a = describeActivity(row("supplier_payment_recorded", { supplier: "Sharma Traders", amountPaise: 50000, paidBy: "in cash" }));
    expect(a).toMatchObject({ actor: "Munshi", title: "noted ₹500 you gave a supplier", meta: "to Sharma Traders, in cash" });
  });

  it("marks money that came in as good news", () => {
    const a = describeActivity(row("payment_link_paid", { newlyPaid: 12050 }, "cashfree"));
    expect(a).toMatchObject({ actor: "Cashfree", tone: "success", title: "confirmed ₹120.50 received" });
  });

  it("flags a delivery with lines it couldn't place", () => {
    const a = describeActivity(row("supplier_delivery", { orderId: "SO-1", received: [1, 2, 3], unplaced: [{ item: "x" }] }, "deliveries"));
    expect(a.tone).toBe("danger");
    expect(a.title).toBe("delivered 3 items");
    expect(a.meta).toBe("1 line couldn't be matched to your stock");
  });

  it("shows what the restock agent checked, decided and why", () => {
    const order = describeActivity(row("restock_advice", { decision: "order", totalPaise: 260000, order: ["Rice: Sells 4 kg a day."], left: ["Poha: 20 kg is already on its way."], looked: ["sales", "your notes", "quote"] }, "restock"));
    expect(order).toMatchObject({ title: "worked out a restock of ₹2,600", meta: "Checked sales, your notes", detail: "Rice: Sells 4 kg a day. · Poha: 20 kg is already on its way." });
    expect(describeActivity(row("restock_advice", { decision: "wait", left: ["Tea: It isn't selling."] }, "restock")).title).toBe("looked into low stock and chose to wait");
  });

  it("still reads sensibly for an action it doesn't know", () => {
    expect(describeActivity(row("something_new", {}, "owner"))).toMatchObject({ actor: "You", title: "something new" });
  });
});

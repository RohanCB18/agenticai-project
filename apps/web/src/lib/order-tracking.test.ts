import { describe, expect, it } from "vitest";
import { orderNumber, trackOrder } from "./order-tracking";

const placedAt = "2026-12-19T11:00:00Z"; // 4:30 pm in India
const after = (minutes: number) => Date.parse(placedAt) + minutes * 60_000;
const order = { status: "paid", method: "upi", placedAt, total: "₹250" } as const;

describe("trackOrder", () => {
  it("waits at the payment until Cashfree has it, with no delivery time yet", () => {
    const t = trackOrder({ ...order, status: "open" }, "RCB", after(2))!;
    expect(t.current).toBe(1);
    expect(t.steps[1]!.detail).toContain("Waiting for ₹250");
    expect(t.eta).toBeNull();
  });

  it("is packing once paid, and never claims it is on the way", () => {
    const t = trackOrder(order, "RCB", after(10))!;
    expect([t.current, t.live, t.status.label]).toEqual([2, true, "Packing"]);
    expect(t.eta!.value).toMatch(/about 5:00\spm/i);
    expect(JSON.stringify(t)).not.toMatch(/on the way|out for delivery/i);
  });

  it("asks a cash customer to keep the money ready, not that it was paid", () => {
    const t = trackOrder({ ...order, method: "cash" }, "RCB", after(1))!;
    expect(t.steps[1]).toMatchObject({ label: "Cash on delivery", detail: "Keep ₹250 ready" });
  });

  it("stops the live pulse well past the usual time, and shows the date on a later day", () => {
    const t = trackOrder(order, "RCB", after(60 * 48))!;
    expect([t.current, t.live]).toEqual([3, false]);
    expect(t.steps[3]!.detail).toContain("ask the shop");
    expect(t.steps[0]!.time).toContain("19 Dec");
  });

  it("has nothing to track for a cancelled order", () => {
    expect(trackOrder({ ...order, status: "cancelled" }, "RCB", after(1))).toBeNull();
    expect(orderNumber("0ed81e58-a6f3-4470-bad3-b200f091ee15")).toBe("0ED81E58");
  });
});

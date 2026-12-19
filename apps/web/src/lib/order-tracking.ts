import type { OrderTrackingProps } from "@/components/ui/order-tracking";

// What an online order's tracker shows. Munshi knows when an order was placed and whether it's
// paid; the shop doesn't report packing or the delivery. So nothing claims the goods are on their
// way: after the usual 30 minutes the tracker says they should have arrived, and to ask the shop.

const USUAL_MINUTES = 30;
/** How long past the usual time before the customer is told to ask. */
const GRACE_MINUTES = 15;

const zone = { timeZone: "Asia/Kolkata" } as const;
const day = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { ...zone, day: "numeric", month: "short" });
const clock = (ms: number) => new Date(ms).toLocaleTimeString("en-IN", { ...zone, hour: "numeric", minute: "2-digit", hour12: true });

export type TrackedOrder = { status: "open" | "paid" | "cancelled"; method: "upi" | "cash"; placedAt: string; total: string };

/** The tracker's steps for an order, or null for a cancelled one. */
export function trackOrder(order: TrackedOrder, shopName: string, now: number): Pick<OrderTrackingProps, "steps" | "current" | "live" | "status" | "eta"> | null {
  if (order.status === "cancelled") return null;
  const placed = Date.parse(order.placedAt);
  const due = placed + USUAL_MINUTES * 60_000;
  const at = (ms: number) => (day(ms) === day(now) ? clock(ms) : `${day(ms)}, ${clock(ms)}`);
  const waiting = order.status === "open";
  const late = !waiting && now > due + GRACE_MINUTES * 60_000;

  const payment = waiting
    ? { label: "Payment", detail: `Waiting for ${order.total} by UPI` }
    : order.method === "upi"
      ? { label: "Paid by UPI", detail: `${order.total} received` }
      : { label: "Cash on delivery", detail: `Keep ${order.total} ready` };

  return {
    steps: [
      { label: "Order placed", detail: `${shopName} has your order`, time: at(placed) },
      { ...payment, time: "" },
      { label: "Packing", detail: waiting ? "Starts once you've paid" : late ? "Done at the shop" : `${shopName} is getting it ready`, time: "" },
      { label: "Delivery", detail: late ? "It should have reached you by now. If not, ask the shop." : "To your door", time: "" },
    ],
    current: waiting ? 1 : late ? 3 : 2,
    live: !late,
    status: waiting ? { label: "Waiting for payment", tone: "warn" } : late ? { label: "Should have arrived", tone: "success" } : { label: "Packing", tone: "accent" },
    eta: waiting ? null : { label: late ? "Was expected" : "Expected", value: late ? at(due) : `about ${at(due)}` },
  };
}

/** The short number a customer can read out: the start of the order's id. */
export const orderNumber = (id: string) => id.slice(0, 8).toUpperCase();

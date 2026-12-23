import type { SupplierAccount, SupplierOrderDue, SupplierPayout } from "./store";
import type { SupplierOrder } from "./supplier";

// What the shop owes a supplier: its orders, less what was paid. Live, 23 Dec 2026, "Sharma Traders
// ko abhi total kitna dena hai" had no right answer anywhere: ₹2,600 paid for no particular order
// was left out, and so was an order waiting on a payment page nobody had paid yet.

/** "Rice 350 kg, Poha 10 kg": what an order was for. */
export const orderGoods = (lines: SupplierOrder["lines"] | null) => lines?.map((l) => `${l.item} ${l.quantity} ${l.unit}`).join(", ") || null;

/** A payment to the supplier. orderId is null when it was for no particular order. */
export type SupplierPayment = { orderId: string | null; amountPaise: number; status: SupplierPayout["status"]; hasPage: boolean };

/**
 * Orders still to be paid, and payment pages still open. Money paid for no particular order, or
 * beyond an order's total, goes to the oldest unpaid orders first, as a wholesaler's own book does.
 * A payment on its way counts as paid, so nothing is offered to be paid twice.
 */
export function supplierAccount(orders: SupplierOrderDue[], payments: SupplierPayment[]): SupplierAccount {
  const oldestFirst = [...orders].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const left = new Map(oldestFirst.map((o) => [o.id, o.totalPaise]));
  const made = payments.filter((p) => p.status === "success" || p.status === "pending");
  let spare = 0;
  for (const p of made) {
    if (p.orderId === null) spare += p.amountPaise;
    // A payment for an order that isn't here (cancelled) says nothing about the others.
    else if (left.has(p.orderId)) left.set(p.orderId, left.get(p.orderId)! - p.amountPaise);
  }
  for (const [id, paise] of left) {
    if (paise >= 0) continue;
    spare -= paise;
    left.set(id, 0);
  }
  for (const [id, paise] of left) {
    const used = Math.min(spare, paise);
    left.set(id, paise - used);
    spare -= used;
  }
  const due = oldestFirst.flatMap((o) => {
    const paise = left.get(o.id)!;
    if (paise === 0) return [];
    return [paise === o.totalPaise ? o : { ...o, totalPaise: paise, ofPaise: o.totalPaise }];
  });
  const pages = made
    .filter((p) => p.status === "pending" && p.hasPage)
    .map((p) => {
      const order = orders.find((o) => o.id === p.orderId);
      return { amountPaise: p.amountPaise, orderRef: order?.orderRef ?? null, goods: order?.goods ?? null };
    });
  return { due: due.reverse(), pages };
}

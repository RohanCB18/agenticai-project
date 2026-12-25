import type { SupplierAccount, SupplierOrderDue, SupplierPayout } from "./store";
import type { SupplierOrder } from "./supplier";

// What the shop owes a supplier: its orders, less what was paid. Live, 23 Dec 2026, "Sharma Traders
// ko abhi total kitna dena hai" had no right answer anywhere: ₹2,600 paid for no particular order
// was left out, and so was an order waiting on a payment page nobody had paid yet.

/** "Rice 350 kg, Poha 10 kg": what an order was for. */
export const orderGoods = (lines: SupplierOrder["lines"] | null) => lines?.map((l) => `${l.item} ${l.quantity} ${l.unit}`).join(", ") || null;

/** A payment to the supplier. orderId is null when it was for no particular order. */
export type SupplierPayment = { orderId: string | null; amountPaise: number; status: SupplierPayout["status"]; hasPage: boolean };

/** How the owner gave a supplier money themselves, outside Munshi, in the words a receipt uses. */
export const PAID_BY = { cash: "in cash", upi: "by UPI", bank: "by bank transfer", cheque: "by cheque" } as const;
export type PaidBy = keyof typeof PAID_BY;

/** "in cash", from what the ledger entry says; an entry without a known way is simply outside Munshi. */
export const paidByWords = (note: string | null) => (note && note in PAID_BY ? PAID_BY[note as PaidBy] : "outside Munshi");

const sum = (amounts: number[]) => amounts.reduce((total, paise) => total + paise, 0);

/**
 * The open payment pages that money given outside Munshi makes wrong, by amount: the page for exactly
 * that amount, or every page once the money covers more than the orders without one. Left open, they
 * ask the owner to pay again what they have just paid.
 */
export function pagesOverpaid(before: SupplierAccount, paidPaise: number): number[] {
  const same = before.pages.find((p) => p.amountPaise === paidPaise);
  if (same) return [same.amountPaise];
  return paidPaise > sum(before.due.map((o) => o.totalPaise)) ? before.pages.map((p) => p.amountPaise) : [];
}

/**
 * Orders still to be paid, and payment pages still open. Money paid for no particular order, or
 * beyond an order's total, goes to the oldest unpaid orders first, as a wholesaler's own book does.
 * A payment on its way counts as paid, so nothing is offered to be paid twice. Money the owner gave
 * outside Munshi counts the same way, with no order named.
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
  // A page still open for something other money has covered isn't owed any more.
  const ordered = sum(orders.map((o) => o.totalPaise));
  const paid = sum(made.filter((p) => !(p.status === "pending" && p.hasPage) && (p.orderId === null || left.has(p.orderId))).map((p) => p.amountPaise));
  let covered = sum(due.map((o) => o.totalPaise)) + sum(pages.map((p) => p.amountPaise)) - Math.max(0, ordered - paid);
  for (const page of pages) {
    const used = Math.min(Math.max(0, covered), page.amountPaise);
    page.amountPaise -= used;
    covered -= used;
  }
  return { due: due.reverse(), pages: pages.filter((p) => p.amountPaise > 0), ...(paid > ordered ? { advancePaise: paid - ordered } : {}) };
}

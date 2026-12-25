import { describe, expect, it } from "vitest";
import { pagesOverpaid, paidByWords, type SupplierPayment, supplierAccount } from "./supplier-account";

const order = (id: string, rupees: number, day: number) => ({ id, orderRef: `ST-${id}`, totalPaise: rupees * 100, createdAt: `2026-12-${day}T09:00:00Z`, goods: `Goods ${id}` });
const paid = (orderId: string | null, rupees: number, over: Partial<SupplierPayment> = {}): SupplierPayment => ({ orderId, amountPaise: Math.round(rupees * 100), status: "success", hasPage: false, ...over });
const owed = (account: ReturnType<typeof supplierAccount>) => [...account.due.map((o) => o.totalPaise), ...account.pages.map((p) => p.amountPaise)].reduce((sum, paise) => sum + paise, 0) / 100;

describe("supplierAccount", () => {
  it("adds up the owner's real account of 23 Dec 2026", () => {
    const account = supplierAccount(
      [order("rava2", 1760, 23), order("rava1", 1462, 22), order("dal", 1500, 21), order("oil", 1780, 20), order("rice", 17472, 19), order("besan", 7114.8, 18), order("old", 3900, 10)],
      [
        paid("rava2", 1760),
        paid("rava1", 1462, { status: "failed" }),
        paid("rava1", 1462, { status: "pending", hasPage: true }),
        paid(null, 2600),
        paid("old", 3900),
        paid(null, 100),
        paid(null, 100),
      ],
    );
    // The loose ₹2,800 went to the oldest unpaid order.
    expect(account.due.map((o) => [o.orderRef, o.totalPaise / 100, o.ofPaise ? o.ofPaise / 100 : null])).toEqual([
      ["ST-dal", 1500, null],
      ["ST-oil", 1780, null],
      ["ST-rice", 17472, null],
      ["ST-besan", 4314.8, 7114.8],
    ]);
    expect(account.pages).toEqual([{ amountPaise: 146200, orderRef: "ST-rava1", goods: "Goods rava1" }]);
    expect(owed(account)).toBe(26528.8);
  });

  it("stays right when what was left of a part-paid order is then paid", () => {
    const orders = [order("a", 1500, 10), order("b", 2000, 11)];
    expect(owed(supplierAccount(orders, [paid(null, 1000)]))).toBe(2500);
    const after = supplierAccount(orders, [paid(null, 1000), paid("a", 500)]);
    expect(after.due.map((o) => [o.orderRef, o.totalPaise])).toEqual([["ST-b", 200000]]);
  });

  it("clears every order when the whole due is paid at once", () => {
    const orders = [order("a", 1500, 10), order("b", 2000, 11)];
    expect(supplierAccount(orders, [paid(null, 3500)])).toEqual({ due: [], pages: [] });
    expect(supplierAccount(orders, [paid("a", 1600), paid(null, 5000)]).due).toEqual([]);
  });

  it("takes money the owner gave themselves off the oldest order, and keeps what is over for the next", () => {
    const orders = [order("a", 1500, 10), order("b", 2000, 11)];
    expect(supplierAccount(orders, [paid(null, 500)]).due.map((o) => [o.orderRef, o.totalPaise / 100])).toEqual([
      ["ST-b", 2000],
      ["ST-a", 1000],
    ]);
    const over = supplierAccount(orders, [paid(null, 4000)]);
    expect(over).toEqual({ due: [], pages: [], advancePaise: 50000 });
    expect(owed(supplierAccount([...orders, order("c", 800, 12)], [paid(null, 4000)]))).toBe(300);
    expect(supplierAccount([], [paid(null, 500)])).toEqual({ due: [], pages: [], advancePaise: 50000 });
  });

  it("doesn't count a payment page as owed once other money has covered its order", () => {
    // The only order waits on its page, and the owner pays it in cash instead.
    const page = paid("a", 1462, { status: "pending", hasPage: true });
    expect(owed(supplierAccount([order("a", 1462, 10)], [page]))).toBe(1462);
    expect(supplierAccount([order("a", 1462, 10)], [page, paid(null, 1462)])).toEqual({ due: [], pages: [] });
    expect(owed(supplierAccount([order("a", 1462, 10)], [page, paid(null, 1000)]))).toBe(462);
  });

  it("knows which open pages money given outside makes wrong", () => {
    const account = supplierAccount([order("a", 1500, 10), order("b", 1462, 11)], [paid("b", 1462, { status: "pending", hasPage: true })]);
    expect(pagesOverpaid(account, 146200)).toEqual([146200]); // the page's own amount
    expect(pagesOverpaid(account, 50000)).toEqual([]); // the page still asks for what is owed
    expect(pagesOverpaid(account, 200000)).toEqual([146200]); // more than the order without a page
  });

  it("says how money was given in the owner's words", () => {
    expect([paidByWords("cash"), paidByWords("upi"), paidByWords(null)]).toEqual(["in cash", "by UPI", "outside Munshi"]);
  });

  it("counts a payment on its way as paid, and a failed or returned one as not", () => {
    const orders = [order("a", 1500, 10)];
    expect(supplierAccount(orders, [paid("a", 1500, { status: "pending" })])).toEqual({ due: [], pages: [] });
    for (const status of ["failed", "reversed"] as const) expect(owed(supplierAccount(orders, [paid("a", 1500, { status })]))).toBe(1500);
    expect(owed(supplierAccount(orders, [paid("cancelled", 900)]))).toBe(1500);
  });
});

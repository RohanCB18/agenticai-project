import { describe, expect, it } from "vitest";
import { comingIn, lastPaid, pacePerDay, type RestockRow, type ShelfItem, stockSentence, todaySlips, topUp, usualDay } from "./today";

const NOW = Date.parse("2026-12-23T11:00:00Z");
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const item = (over: Partial<ShelfItem>): ShelfItem => ({ id: "rava", name: "Rava", aliases: [], unit: "kg", stock: 3, alertAt: 10, fill: 0.1, perDay: 1.3, daysLeft: 2.3, coming: 0, ...over });
const row = (over: Partial<RestockRow>): RestockRow => ({ id: "a1", status: "pending", summary: "", payload: { kind: "restock", productIds: ["rava"] }, amount_paise: 132_000, created_at: ago(0), expires_at: ago(-1), ...over });
const slips = (over: Partial<Parameters<typeof todaySlips>[0]>) => todaySlips({ restock: [], shelf: [], owing: [], now: NOW, ...over });

describe("how long stock lasts", () => {
  it("goes by the last week, or the last month when the week had no sales", () => {
    const pace = pacePerDay(
      [
        { product_id: "rice", delta: -14, created_at: ago(2) },
        { product_id: "rice", delta: -100, created_at: ago(20) },
        { product_id: "tea", delta: "-3", created_at: ago(20) },
        { product_id: "salt", delta: -9, created_at: ago(40) },
        { product_id: "poha", delta: 20, created_at: ago(1) },
      ],
      NOW,
    );
    expect([...pace]).toEqual([["rice", 2], ["tea", 0.1]]);
  });

  it("counts what is on its way, not what came or never did", () => {
    const products = [{ id: "poha", name: "Poha", aliases: [] }];
    const order = (status: string, days: number) => ({ status, created_at: ago(days), lines: [{ requested: "poha", item: "Poha", quantity: 20 }] });
    expect([...comingIn([order("confirmed", 1), order("delivered", 1), order("confirmed", 9)], products, NOW)]).toEqual([["poha", 20]]);
  });

  it("suggests an order that is worth making", () => {
    expect([0, 3, 10, 573].map((stock) => topUp({ stock, alertAt: 10 }))).toEqual([20, 17, 10, 10]);
  });

  it("says it in one sentence", () => {
    expect(stockSentence(item({}))).toBe("Sells 1.3 kg a day, so it lasts about 2 days.");
    expect(stockSentence(item({ stock: 0, daysLeft: 0, coming: 20 }))).toBe("Sold out. Sells 1.3 kg a day. 20 kg is on its way.");
    expect(stockSentence(item({ daysLeft: null, perDay: 0 }))).toBe("Hasn't sold in the last 30 days.");
  });
});

describe("Munshi's slips", () => {
  it("shows the restock agent at work, then its question, and doesn't repeat the product", () => {
    expect(slips({ shelf: [item({})], restock: [row({ status: "expired", payload: { kind: "restock", holding: true, productIds: ["rava"] }, amount_paise: null })] })).toMatchObject([{ kind: "thinking", title: "Working out Rava" }]);
    expect(slips({ shelf: [item({})], restock: [row({})] })).toMatchObject([{ kind: "ask", title: "Rava order, ₹1,320" }]);
  });

  it("leaves out a question that ran out, and an agent that stopped", () => {
    const old = [row({ expires_at: ago(0.1) }), row({ status: "expired", created_at: ago(1), payload: { kind: "restock", holding: true, productIds: ["rava"] } }), row({ status: "approved" })];
    expect(slips({ restock: old })).toEqual([]);
  });

  it("shows a repeated question once, and none about goods refilled since", () => {
    const shelf = [item({}), item({ id: "rice", name: "Rice", stock: 573, daysLeft: 51 }), item({ id: "besan", name: "Besan", stock: 4, coming: 20 })];
    const about = (id: string, product: string, hours: number, amount_paise: number) => row({ id, amount_paise, created_at: ago(hours / 24), payload: { kind: "restock", productIds: [product] } });
    const restock = [about("old", "rava", 5, 180_000), about("new", "rava", 2, 134_000), about("rice", "rice", 6, 130_000), about("besan", "besan", 1, 90_000)];
    expect(slips({ shelf, restock }).map((s) => s.id)).toEqual(["new"]);
  });

  it("asks for what runs out soonest, but not what is on its way or lasts for weeks", () => {
    const shelf = [
      item({ id: "besan", name: "Besan", stock: 8, daysLeft: 2.5, coming: 20 }),
      item({}),
      item({ id: "surf", name: "Surf Excel", stock: 9, daysLeft: 21 }),
      item({ id: "eggs", name: "Eggs", unit: "dozen", stock: 0, alertAt: 2, daysLeft: 0 }),
      item({ id: "rice", name: "Rice", stock: 573, daysLeft: 50 }),
    ];
    expect(slips({ shelf }).map((s) => [s.title, s.ask])).toEqual([["Eggs is sold out", "Eggs 4 dozen mangwao"], ["Rava lasts about 2 days", "Rava 17 kg mangwao"]]);
  });

  it("reminds about large accounts that went quiet", () => {
    const owes = (name: string, owedPaise: number, paid: number | null, credit: number) => ({ id: name, name, owedPaise, lastPaidAt: paid === null ? null : ago(paid), lastCreditAt: ago(credit) });
    const got = slips({ owing: [owes("Suresh", 45_000, null, 30), owes("Ramesh", 124_050, 18, 20), owes("Fatima", 900_000, 40, 1)] });
    expect(got.map((s) => [s.title, s.text])).toEqual([["Ramesh owes ₹1,240.50", "Paid 18 days ago."], ["Suresh owes ₹450", "Nothing paid yet."]]);
  });

  it("tells when someone last paid", () => {
    expect([0, 1, 5].map((d) => lastPaid({ lastPaidAt: ago(d) }, NOW))).toEqual(["Paid today", "Paid yesterday", "Paid 5 days ago"]);
  });
});

it("compares today with a usual day only when there are enough days", () => {
  expect(usualDay([100, 0, 200, 300, 50])).toBe(200);
  expect(usualDay([0, 200, 300, 50])).toBeNull();
});

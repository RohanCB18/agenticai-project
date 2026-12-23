import { beforeEach, describe, expect, it } from "vitest";
import { replyFooter } from "./receipts";
import { quantitiesInWords, unitSaid } from "./shortage";
import type { Product } from "./store";
import { latestQuoteId, type QuoteRequestItem, type SupplierAgent } from "./supplier";
import { MemoryStore } from "./testing/memory-store";
import { forgetOldToolResults } from "./threads";
import { createKhataTools } from "./tools";

const rice: Product = { id: "prd_rice", name: "Rice", aliases: ["chawal"], unit: "kg", stockQty: 73, reorderLevel: 10, pricePaise: 6000 };
const maggi: Product = { id: "prd_maggi", name: "Maggi", aliases: [], unit: "packet", stockQty: 12, reorderLevel: 5, pricePaise: 1400 };

/** Sells at a flat price per unit, with a minimum order. */
class Wholesaler {
  readonly name = "Sharma Traders";
  asked: QuoteRequestItem[][] = [];
  fail = false;
  constructor(private perUnit = 50, private minimum = 1000) {}
  async quote(items: QuoteRequestItem[]) {
    if (this.fail) throw new Error("ECONNREFUSED");
    this.asked.push(items);
    const rupees = items.reduce((sum, i) => sum + i.quantity * this.perUnit, 0);
    return {
      supplier: this.name,
      lines: items.map((i) => ({ item: i.name, quantity: i.quantity, unit: i.unit ?? "kg", amount: `₹${i.quantity * this.perUnit}` })),
      unavailable: [],
      total: `₹${rupees}`,
      totalPaise: rupees * 100,
      discount: null,
      minimumOrder: `₹${this.minimum.toLocaleString("en-IN")}`,
      meetsMinimum: rupees >= this.minimum,
      deliverySlot: "tomorrow",
      payment: "on delivery",
      validUntil: "tonight",
      quoteId: "quote-1",
    };
  }
}

const said = (text: string) => ({ toolCallId: "t1", messages: [{ role: "user", content: text }], context: {} }) as never;
const SALE = "76 kg chawal 4380 mein becha";

let store: MemoryStore;
let wholesaler: Wholesaler;
const turn = (supplier: Wholesaler | undefined = wholesaler) => createKhataTools(store, "RCB general stores", { supplier: supplier as unknown as SupplierAgent });

beforeEach(async () => {
  store = new MemoryStore();
  store.products.push({ ...rice }, { ...maggi });
  await store.addCustomer({ name: "Ramesh" });
  wholesaler = new Wholesaler();
});

const nothingSaved = () => {
  expect(store.products[0]!.stockQty).toBe(73);
  expect(store.entries).toHaveLength(0);
};

describe("selling more than the shop has", () => {
  it.each(["stock first", "money first"])("saves neither the stock nor the sale when both are called at once (%s)", async (order) => {
    const tools = turn();
    const stock = () => tools.updateStock.execute!({ productName: "chawal", change: -76, reason: "sale" }, said(SALE));
    const money = () => tools.recordSale.execute!({ kind: "sale", amount: 4380 }, said(SALE));
    const results = await Promise.all((order === "stock first" ? [stock, money] : [money, stock]).map((call) => call()));
    expect(results.map((r) => (r as { status: string }).status).sort()).toEqual(["not_enough_stock", "not_saved"]);
    nothingSaved();
  });

  it("catches it from the owner's words when only the money is recorded", async () => {
    expect(await turn().recordSale.execute!({ kind: "sale", amount: 4380 }, said(SALE))).toMatchObject({ status: "not_enough_stock", product: "Rice", asked: "76 kg", inStock: "73 kg" });
    expect(await turn().recordCredit.execute!({ customerName: "Ramesh", amount: 4380 }, said("Ramesh ne 76 kg chawal liya 4380 ka"))).toMatchObject({ status: "not_enough_stock" });
    nothingSaved();
  });

  it("comes with the wholesaler's quote for this sale and twice the alert level", async () => {
    const out = await turn().updateStock.execute!({ productName: "chawal", change: -76, reason: "sale" }, said(SALE));
    expect(wholesaler.asked).toEqual([[{ name: "Rice", quantity: 23, unit: "kg", retailPricePaise: 6000 }]]);
    expect(out).toMatchObject({ supplier: "Sharma Traders", total: "₹1150", deliverySlot: "tomorrow", quoteId: "quote-1" });
  });

  it("raises a small order to the wholesaler's minimum, but not a very small one", async () => {
    const near = new Wholesaler(30);
    expect(await turn(near).updateStock.execute!({ productName: "chawal", change: -76, reason: "sale" }, said(SALE))).toMatchObject({ total: "₹1020", quoteId: "quote-1" });
    const far = new Wholesaler(1);
    const out = await turn(far).updateStock.execute!({ productName: "chawal", change: -76, reason: "sale" }, said(SALE));
    expect(out).toMatchObject({ belowMinimum: "Sharma Traders takes orders from ₹1,000" });
    expect(out).not.toHaveProperty("quoteId");
  });

  it("still refuses when the wholesaler is down or there is none", async () => {
    wholesaler.fail = true;
    expect(await turn().updateStock.execute!({ productName: "chawal", change: -76, reason: "sale" }, said(SALE))).toMatchObject({ status: "not_enough_stock", inStock: "73 kg" });
    expect(await createKhataTools(store).updateStock.execute!({ productName: "chawal", change: -76, reason: "sale" }, said(SALE))).toMatchObject({ status: "not_enough_stock" });
    nothingSaved();
  });

  it("saves a sale of exactly what is left, once, and other entries as before", async () => {
    const tools = turn();
    const text = "73 kg chawal 4200 mein becha";
    expect(await tools.updateStock.execute!({ productName: "chawal", change: -73, reason: "sale" }, said(text))).toMatchObject({ status: "updated", stock: "0 kg" });
    // The stock has already moved: the money is checked against the stock the turn began with.
    expect(await tools.recordSale.execute!({ kind: "sale", amount: 4200 }, said(text))).toMatchObject({ status: "recorded" });
    expect(await turn().recordSale.execute!({ kind: "expense", amount: 800 }, said("bijli ka bill 800"))).toMatchObject({ status: "recorded" });
  });

  it("sells again once the owner corrects a wrong count", async () => {
    const tools = turn();
    const text = "Shelf pe 100 kg hai, 76 kg chawal 4380 mein becha";
    await tools.updateStock.execute!({ productName: "chawal", change: 27, reason: "correction" }, said(text));
    expect(await tools.updateStock.execute!({ productName: "chawal", change: -76, reason: "sale" }, said(text))).toMatchObject({ status: "updated", stock: "24 kg" });
    expect(await tools.recordSale.execute!({ kind: "sale", amount: 4380 }, said(text))).toMatchObject({ status: "recorded" });
  });

  it("keeps the quote for the owner's 'haan' in the next message", async () => {
    const value = await turn().updateStock.execute!({ productName: "chawal", change: -76, reason: "sale" }, said(SALE));
    const thread = [
      { role: "user", content: SALE },
      { role: "tool", content: [{ type: "tool-result", toolCallId: "t1", toolName: "updateStock", output: { type: "json", value } }] },
      { role: "assistant", content: "Utna stock nahi hai, sirf 73 kg hai. Order karun?" },
      { role: "user", content: "haan" },
    ] as never;
    expect(latestQuoteId(forgetOldToolResults(thread))).toBe("quote-1");
  });

  it("puts no false warning under the reply", () => {
    const turnOf = { ownerText: SALE, reply: "Sirf 73 kg chawal hai, sale record nahi hua.", actions: [], awaitingApproval: false, repeatAsked: true };
    expect(replyFooter(turnOf)).toEqual({ receipts: [], notice: null });
  });
});

describe("unitSaid", () => {
  it.each([
    ["Urad dal 10 kg mangwao", 10, "kg"],
    ["Basmati rice 30kg mangwao", 30, "kg"],
    ["20 packet biscuit aur 5 litre tel", 5, "litre"],
    ["Colgate 20 piece mangwao", 20, "piece"],
    ["ಉದ್ದಿನ ಬೇಳೆ 10 ಕೆಜಿ ಬೇಕು", 10, "kg"],
    ["10 kg urad aur 10 packet noodles", 10, null],
    ["haan", 10, null],
  ])("%s, %d: %s", (text, quantity, unit) => expect(unitSaid(text, quantity)).toBe(unit));
});

describe("quantitiesInWords", () => {
  const found = (text: string) => quantitiesInWords(text, [rice, maggi]).map((g) => [g.product.name, g.quantity]);
  it.each([
    [SALE, [["Rice", 76]]],
    ["76kg chawal bika", [["Rice", 76]]],
    ["chawal 76 kg becha", [["Rice", 76]]],
    ["76 किलो चावल बेचा", [["Rice", 76]]],
    ["500 gram chawal aur 3 packet Maggi", [["Rice", 0.5], ["Maggi", 3]]],
    ["1,200 kg chawal", [["Rice", 1200]]],
    // No quantity in the product's own unit: left alone.
    ["450 ka chawal", []],
    ["2 bag chawal becha", []],
    ["chawal 120 mein becha", []],
  ])("%s", (text, expected) => {
    expect(found(text)).toEqual(expected);
  });
});

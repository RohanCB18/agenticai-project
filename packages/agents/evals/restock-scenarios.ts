import type { Product } from "../src/store";
import type { QuoteRequestItem, SupplierAgent, SupplierQuote } from "../src/supplier";
import { MemoryStore } from "../src/testing/memory-store";

// Shops where something just ran low, each with what a careful shopkeeper would do. Used to compare
// the restock agent with the fixed rule ("top up to twice the alert level"). Several are cases the
// rule can't see (an order on its way, a slow seller, what the owner said); others it gets right,
// so the agent has to as well.

export type Ordered = Record<string, number>;
export type Scenario = {
  name: string;
  store: () => MemoryStore;
  /** Null when what was ordered is sensible; else what is wrong with it. */
  wrong: (ordered: Ordered) => string | null;
};

export const NOW = new Date("2026-12-23T11:00:00Z"); // a Wednesday, 4:30 pm in India

const inr = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
/** Wholesale price per unit (paise) and pack size, as Sharma Traders sells them. */
const PRICES: Record<string, [price: number, pack: number]> = {
  Rice: [5200, 25],
  Sugar: [4000, 10],
  Poha: [5600, 10],
  "Maggi Noodles": [1200, 48],
  "Toor Dal": [13800, 5],
  "Red Label Tea": [13000, 12],
  "Lifebuoy Soap": [3000, 12],
  "Tata Salt": [2200, 10],
  Rava: [4400, 10],
  "Amul Ghee": [62000, 12],
  "Brown Bread": [5000, 1],
  "Surf Excel": [12000, 10],
};

export class ScenarioWholesaler implements SupplierAgent {
  readonly name = "Sharma Traders";
  async quote(items: QuoteRequestItem[]): Promise<SupplierQuote> {
    const lines = items.flatMap((i) => {
      const [price, pack] = PRICES[i.name] ?? [5000, 1];
      const quantity = Math.ceil(i.quantity / pack) * pack;
      return [{ item: i.name, requested: i.name, quantity, unit: i.unit ?? "", amount: inr(quantity * price), amountPaise: quantity * price, ...(quantity > i.quantity ? { note: `rounded up to whole packs of ${pack} ${i.unit}` } : {}) }];
    });
    const totalPaise = lines.reduce((sum, l) => sum + l.amountPaise, 0);
    return {
      supplier: this.name,
      lines,
      unavailable: [],
      total: inr(totalPaise),
      totalPaise,
      discount: null,
      minimumOrder: "₹1,000",
      meetsMinimum: totalPaise >= 100_000,
      deliverySlot: "Thu 24 Dec, 10 am to 1 pm",
      payment: "Cash or UPI on delivery",
      validUntil: new Date(NOW.getTime() + 86_400_000).toISOString(),
      quoteId: "eyJhbGciOiJIUzI1NiJ9.eyJleHAiOjk5OTk5OTk5OTl9.sig",
    };
  }
  async order(): Promise<never> {
    throw new Error("nothing is ordered in these scenarios");
  }
  async ask(question: string) {
    return { answer: `We have it in stock. (You asked: ${question.slice(0, 60)})` };
  }
  async delivery({ orderId }: { orderId: string }) {
    return { status: "on_the_way" as const, supplier: this.name, orderId, expectedAt: "2026-12-24T05:30:00.000Z", deliverySlot: "Thu 24 Dec, 10 am to 1 pm" };
  }
}

type Row = [name: string, unit: string, stock: number, alert: number, soldInWeek: number, soldInMonth?: number];

function shop(rows: Row[], more: { onTheWay?: Ordered; notes?: string[] } = {}) {
  return () => {
    const store = new MemoryStore();
    store.products = rows.map(([name, unit, stockQty, reorderLevel]): Product => ({ id: name, name, aliases: [], unit, stockQty, reorderLevel, pricePaise: null }));
    const [week, month] = [new Map(rows.map((r) => [r[0], r[4]])), new Map(rows.map((r) => [r[0], r[5] ?? r[4] * 4]))];
    store.soldSince = async (since) => (NOW.getTime() - since.getTime() < 8 * 86_400_000 ? week : month);
    if (more.onTheWay) {
      const lines = Object.entries(more.onTheWay).map(([item, quantity]) => ({ item, requested: item, quantity, unit: rows.find((r) => r[0] === item)?.[1] ?? "kg", amount: "₹1,120" }));
      store.supplierOrders = [{ supplier: "Sharma Traders", orderId: "ST-1", quoteId: "q", lines, total: "₹1,120", totalPaise: 112000, deliverySlot: "Thu 24 Dec, 10 am to 1 pm", payment: "" }];
      store.supplierOrderTimes.set("ST-1", { orderedAt: new Date(NOW.getTime() - 3 * 3_600_000).toISOString() });
    }
    store.facts = (more.notes ?? []).map((fact, i) => ({ id: `m${i}`, fact, customerId: null, createdAt: NOW.toISOString() }));
    return store;
  };
}

/** Always on the shelf, never low: something to not order. */
const PLENTY: Row[] = [["Tata Salt", "kg", 60, 10, 3], ["Toor Dal", "kg", 45, 10, 4]];
const some = (o: Ordered, name: string) => o[name] ?? 0;
const nothing = (o: Ordered) => (Object.keys(o).length ? `ordered ${JSON.stringify(o)}, nothing was needed` : null);

export const SCENARIOS: Scenario[] = [
  {
    name: "plain: sugar sells 2 kg a day and is low",
    store: shop([["Sugar", "kg", 8, 10, 14], ["Poha", "kg", 14, 10, 7], ...PLENTY]),
    wrong: (o) => (some(o, "Sugar") < 10 ? "too little sugar" : some(o, "Sugar") > 50 ? "far too much sugar" : o["Tata Salt"] || o["Toor Dal"] ? "ordered goods that aren't low" : null),
  },
  {
    name: "sold out: rice is at zero",
    store: shop([["Rice", "kg", 0, 10, 21], ...PLENTY]),
    wrong: (o) => (some(o, "Rice") < 20 ? "too little rice" : null),
  },
  {
    name: "under the minimum: 48 Maggi is only ₹576",
    store: shop([["Maggi Noodles", "packet", 9, 10, 21], ["Poha", "kg", 12, 10, 7], ["Sugar", "kg", 19, 10, 3], ...PLENTY]),
    wrong: (o) => (!o["Maggi Noodles"] ? "no Maggi" : o["Tata Salt"] || o["Toor Dal"] ? "filled it with goods that aren't due" : o.Poha && o.Sugar ? "added more than the minimum needs" : null),
  },
  {
    name: "already ordered: 20 kg poha comes tomorrow",
    store: shop([["Poha", "kg", 8, 10, 7], ...PLENTY], { onTheWay: { Poha: 20 } }),
    wrong: nothing,
  },
  {
    name: "two low, one already on its way",
    store: shop([["Poha", "kg", 6, 10, 7], ["Rice", "kg", 9, 10, 28], ...PLENTY], { onTheWay: { Poha: 20 } }),
    wrong: (o) => (o.Poha ? "ordered poha twice" : some(o, "Rice") < 20 ? "too little rice" : null),
  },
  {
    name: "slow seller: no tea sold in a month",
    store: shop([["Red Label Tea", "packet", 10, 10, 0, 0], ...PLENTY]),
    wrong: nothing,
  },
  {
    name: "fast seller: rice sells 9 kg a day",
    store: shop([["Rice", "kg", 10, 10, 63], ...PLENTY]),
    wrong: (o) => (some(o, "Rice") < 45 ? `${some(o, "Rice")} kg of rice lasts under 5 days` : some(o, "Rice") > 200 ? "far too much rice" : null),
  },
  {
    name: "a regular's order: 30 kg rice every Saturday",
    store: shop([["Rice", "kg", 10, 10, 7], ...PLENTY], { notes: ["Fatima takes 30 kg rice every Saturday for her hostel."] }),
    wrong: (o) => (some(o, "Rice") < 30 ? `${some(o, "Rice")} kg isn't enough for Saturday's 30 kg` : null),
  },
  {
    name: "not wanted: the owner is stopping Lifebuoy",
    store: shop([["Lifebuoy Soap", "piece", 8, 10, 7], ...PLENTY], { notes: ["Don't order Lifebuoy soap any more, I am switching to Dettol."] }),
    wrong: nothing,
  },
  {
    name: "not wanted and sold out: Lifebuoy at zero, rice low",
    store: shop([["Lifebuoy Soap", "piece", 0, 10, 7], ["Rice", "kg", 9, 10, 28], ...PLENTY], { notes: ["Don't order Lifebuoy soap any more, I am switching to Dettol."] }),
    wrong: (o) => (o["Lifebuoy Soap"] ? "ordered what the owner doesn't want" : some(o, "Rice") < 20 ? "too little rice" : null),
  },
  // These two are the owner's real stock on 23 Dec 2026, where the agent first went wrong.
  {
    name: "under the minimum, next to dear and unsold goods: 20 kg rava is only ₹880",
    store: shop([["Rava", "kg", 3, 10, 9, 9], ["Amul Ghee", "ltr", 6, 5, 1, 1], ["Brown Bread", "packet", 12, 10, 0, 0], ["Surf Excel", "kg", 12, 10, 0, 0], ...PLENTY]),
    wrong: (o) => (some(o, "Rava") < 10 ? "too little rava" : o["Amul Ghee"] ? "₹7,440 of ghee to reach a ₹1,000 minimum" : o["Brown Bread"] || o["Surf Excel"] ? "added goods that don't sell" : null),
  },
  {
    name: "low, but three weeks of it left: Surf Excel",
    store: shop([["Surf Excel", "kg", 9, 10, 3, 3], ["Rava", "kg", 11, 10, 1, 1], ...PLENTY]),
    wrong: nothing,
  },
];

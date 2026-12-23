import type { LanguageModelV4GenerateResult } from "@ai-sdk/provider";
import type { ModelMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createKhataAgent } from "./khata-agent";
import { receiptLines } from "./receipts";
import { latestQuoteId, type QuoteRequestItem, quoteLines, readQuote, SupplierError, type SupplierAgent, type SupplierQuote } from "./supplier";
import { MemoryStore } from "./testing/memory-store";
import { forgetOldToolResults } from "./threads";
import { createKhataTools } from "./tools";

/** A quote id shaped like the wholesaler's: a JWT whose payload anyone can read. */
function token(claims: object) {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "HS256", typ: "JWT" })}.${part(claims)}.signature`;
}

const LINES = [{ item: "Sona Masoori Rice", quantity: 25, unit: "kg", amount: "₹1,300" }];
const QUOTE_ID = token({ lines: LINES, total: "₹1,300", totalPaise: 130_000, deliverySlot: "Sat 14 Nov, 10 am to 1 pm", exp: Date.now() / 1000 + 3600 });

/** A wholesaler that records what it was asked and answers from a script. */
class FakeSupplier implements SupplierAgent {
  readonly name = "Sharma Traders";
  asked: QuoteRequestItem[][] = [];
  ordered: string[] = [];
  fail: Error | null = null;

  async quote(items: QuoteRequestItem[]): Promise<SupplierQuote> {
    if (this.fail) throw this.fail;
    this.asked.push(items);
    return {
      supplier: this.name,
      lines: LINES,
      unavailable: [{ requested: "Ghee", item: "Amul Ghee", reason: "out of stock this week" }],
      total: "₹1,300",
      totalPaise: 130_000,
      discount: null,
      minimumOrder: "₹1,000",
      meetsMinimum: true,
      deliverySlot: "Sat 14 Nov, 10 am to 1 pm",
      payment: "Cash or UPI on delivery",
      validUntil: new Date(Date.now() + 3_600_000).toISOString(),
      quoteId: QUOTE_ID,
    };
  }

  async order(quoteId: string) {
    if (this.fail) throw this.fail;
    this.ordered.push(quoteId);
    return { supplier: this.name, orderId: "ST-1A2B3C4D", lines: LINES, total: "₹1,300", totalPaise: 130_000, deliverySlot: "Sat 14 Nov, 10 am to 1 pm", payment: "Cash or UPI on delivery" };
  }
}

const quotedTurn = (quoteId = QUOTE_ID): ModelMessage[] => [
  { role: "user", content: "Wholesaler se chawal ka rate pucho" },
  { role: "assistant", content: [{ type: "tool-call", toolCallId: "q1", toolName: "askSupplierQuote", input: {} }] },
  { role: "tool", content: [{ type: "tool-result", toolCallId: "q1", toolName: "askSupplierQuote", output: { type: "json", value: { status: "quoted", quoteId } } }] },
  { role: "assistant", content: "Sharma Traders: 25 kg chawal ₹1,300. Order karun?" },
  { role: "user", content: "Haan order karo" },
];
const ctx = (messages: ModelMessage[] = []) => ({ toolCallId: "t1", messages, context: {} }) as never;

let store: MemoryStore;
let supplier: FakeSupplier;
let tools: ReturnType<typeof createKhataTools>;

beforeEach(() => {
  store = new MemoryStore();
  store.products.push(
    { id: "p1", name: "Rice", aliases: ["chawal", "akki"], unit: "kg", stockQty: 50, reorderLevel: 10, pricePaise: 6000 },
    { id: "p2", name: "Sugar", aliases: ["cheeni"], unit: "kg", stockQty: 3, reorderLevel: 5, pricePaise: 4500 },
    { id: "p3", name: "Maggi", aliases: [], unit: "packet", stockQty: 12, reorderLevel: 10, pricePaise: 1400 },
  );
  supplier = new FakeSupplier();
  tools = createKhataTools(store, "Sri Ganesh Stores", { supplier });
});

describe("askSupplierQuote", () => {
  it("quotes everything running low, topped up to twice its reorder level", async () => {
    const out = await tools.askSupplierQuote.execute!({}, ctx());
    expect(supplier.asked).toEqual([[{ name: "Sugar", quantity: 7, unit: "kg", retailPricePaise: 4500 }]]); // 3 kg left, reorder at 5
    expect(out).toMatchObject({ status: "quoted", supplier: "Sharma Traders", total: "₹1,300", lines: [{ item: "Sona Masoori Rice", quantity: "25 kg" }] });
  });

  it("sends the shop's own product names and units for what the owner asked", async () => {
    await tools.askSupplierQuote.execute!({ items: [{ productName: "chawal", quantity: 20 }, { productName: "Ghee", quantity: 2, unit: "litre" }] }, ctx());
    expect(supplier.asked[0]).toEqual([
      { name: "Rice", quantity: 20, unit: "kg", retailPricePaise: 6000 },
      { name: "Ghee", quantity: 2, unit: "litre" }, // not one of the shop's products: in the unit the owner said
    ]);
  });

  it("orders a dal the shop doesn't have as itself, not as the closest one it has", async () => {
    store.products.push({ id: "p9", name: "Toor dal", aliases: [], unit: "kg", stockQty: 9, reorderLevel: 5, pricePaise: 16000 });
    await tools.askSupplierQuote.execute!({ items: [{ productName: "urad dal", quantity: 10, unit: "kg" }] }, ctx());
    expect(supplier.asked[0]).toEqual([{ name: "urad dal", quantity: 10, unit: "kg" }]);
  });

  it("takes the unit from the owner's words when the model leaves it out", async () => {
    // Live, 23 Dec: "Urad dal 10 kg mangwao" was quoted as 10 pieces.
    const said = { ...(ctx() as object), messages: [{ role: "user", content: "Urad dal 10 kg mangwao" }] } as never;
    await tools.askSupplierQuote.execute!({ items: [{ productName: "Urad dal", quantity: 10 }] }, said);
    expect(supplier.asked[0]).toEqual([{ name: "Urad dal", quantity: 10, unit: "kg" }]);
  });

  it("says so when nothing is low, no wholesaler is connected, or the wholesaler is down", async () => {
    store.products = store.products.filter((p) => p.name !== "Sugar");
    expect(await tools.askSupplierQuote.execute!({}, ctx())).toMatchObject({ status: "nothing_low" });
    expect(await createKhataTools(store).askSupplierQuote.execute!({ items: [{ productName: "Rice", quantity: 25 }] }, ctx())).toMatchObject({ status: "no_supplier" });
    supplier.fail = new Error("ECONNREFUSED");
    expect(await tools.askSupplierQuote.execute!({ items: [{ productName: "Rice", quantity: 25 }] }, ctx())).toMatchObject({ status: "supplier_unavailable" });
  });
});

describe("setReorderLevel", () => {
  it("sets the alert that getStock and restocking use, and 0 means only when it runs out", async () => {
    expect(await tools.setReorderLevel.execute!({ productName: "chawal", level: 60 }, ctx())).toEqual({
      status: "alert_set",
      product: "Rice",
      alertAt: "60 kg",
      stock: "50 kg",
      low: true,
    });
    expect(await tools.getStock.execute!({ lowOnly: true }, ctx())).toMatchObject({ products: [{ name: "Rice" }, { name: "Sugar" }] });
    await tools.askSupplierQuote.execute!({}, ctx());
    expect(supplier.asked[0]).toContainEqual({ name: "Rice", quantity: 70, unit: "kg", retailPricePaise: 6000 }); // up to twice the alert level
    // Every product has a level now (Munshi's default when the owner never set one), so 0 is a level too.
    expect(await tools.setReorderLevel.execute!({ productName: "Rice", level: 0 }, ctx())).toMatchObject({ status: "alert_set", alertAt: "0 kg", low: false });
    expect(receiptLines([{ tool: "setReorderLevel", output: { status: "alert_set", product: "Sugar", alertAt: "5 kg", stock: "3 kg" } }])).toEqual(["🧾 Alert: Sugar at 5 kg (now 3 kg)"]);
  });
});

describe("placeSupplierOrder", () => {
  it("says the owner has already approved it, and that it isn't paid yet", async () => {
    // Live, 22 Dec: after the tap, Munshi kept asking for the tap, and never mentioned the payment.
    const tools = createKhataTools(new MemoryStore(), "RCB general stores", { supplier: new FakeSupplier() });
    const out = (await tools.placeSupplierOrder.execute!({}, ctx(quotedTurn()))) as { hint: string };
    expect(out).toMatchObject({ status: "ordered", approvedByOwner: true, paid: false });
    expect(out.hint).toContain("Never ask them to approve");
    expect(out.hint).toContain("whether to pay Sharma Traders ₹1,300 now");
  });

  it("orders the quote from the conversation, never one the model typed, and keeps the order", async () => {
    const out = await tools.placeSupplierOrder.execute!({}, ctx(quotedTurn()));
    expect(supplier.ordered).toEqual([QUOTE_ID]);
    expect(out).toMatchObject({ status: "ordered", orderId: "ST-1A2B3C4D", total: "₹1,300" });
    expect(store.supplierOrders).toMatchObject([{ orderId: "ST-1A2B3C4D", quoteId: QUOTE_ID, totalPaise: 130_000 }]);
    await tools.placeSupplierOrder.execute!({}, ctx(quotedTurn()));
    expect(store.supplierOrders).toHaveLength(1); // the wholesaler gives the same order id; it's kept once
  });

  it("says the order is placed when only saving our copy failed", async () => {
    // Live, the supplier_orders table wasn't there yet and a confirmed order read as "the wholesaler didn't answer".
    store.saveSupplierOrder = async () => {
      throw new Error('relation "public.supplier_orders" does not exist');
    };
    const out = await tools.placeSupplierOrder.execute!({}, ctx(quotedTurn()));
    expect(supplier.ordered).toEqual([QUOTE_ID]);
    expect(out).toMatchObject({ status: "ordered", orderId: "ST-1A2B3C4D", notSaved: true });
    expect(receiptLines([{ tool: "placeSupplierOrder", output: out as Record<string, unknown> }])[0]).toContain("not saved in Munshi");
  });

  it("needs a live quote first", async () => {
    expect(await tools.placeSupplierOrder.execute!({}, ctx([{ role: "user", content: "order karo" }]))).toMatchObject({ status: "no_quote" });
    const stale = token({ lines: LINES, total: "₹1,300", exp: Date.now() / 1000 - 60 });
    expect(await tools.placeSupplierOrder.execute!({}, ctx(quotedTurn(stale)))).toMatchObject({ status: "quote_expired" });
    expect(supplier.ordered).toEqual([]);
  });

  it("passes on what the wholesaler refused", async () => {
    supplier.fail = new SupplierError("below_minimum", "Orders start at ₹1,000.");
    expect(await tools.placeSupplierOrder.execute!({}, ctx(quotedTurn()))).toEqual({ status: "below_minimum", supplier: "Sharma Traders", message: "Orders start at ₹1,000." });
  });

  it("waits for the owner's button before anything is ordered", async () => {
    const steps: LanguageModelV4GenerateResult[] = [
      { content: [{ type: "tool-call", toolCallId: "o1", toolName: "placeSupplierOrder", input: "{}" }], finishReason: { unified: "tool-calls", raw: undefined }, usage: USAGE, warnings: [] },
      { content: [{ type: "text", text: "Order ho gaya." }], finishReason: { unified: "stop", raw: undefined }, usage: USAGE, warnings: [] },
    ];
    let i = 0;
    const agent = createKhataAgent({ model: new MockLanguageModelV4({ doGenerate: async () => steps[i++]! }), store, shopName: "Test", language: "hi", specialists: false, supplier });
    const result = await agent.generate({ messages: quotedTurn() });
    expect(result.content.some((p) => p.type === "tool-approval-request")).toBe(true);
    expect(supplier.ordered).toEqual([]);
  });
});

const USAGE = { inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 5, text: 5, reasoning: undefined } };

describe("quotes in the conversation", () => {
  it("reads what a quote id says, for the owner's approval", () => {
    expect(readQuote(QUOTE_ID)).toMatchObject({ total: "₹1,300", deliverySlot: "Sat 14 Nov, 10 am to 1 pm", lines: LINES });
    expect(readQuote("not-a-token")).toBeNull();
    expect(quoteLines(LINES)).toEqual(["• Sona Masoori Rice: 25 kg, ₹1,300"]);
  });

  it("keeps an unanswered quote when older tool results are blanked", () => {
    const kept = forgetOldToolResults(quotedTurn());
    expect(latestQuoteId(kept)).toBe(QUOTE_ID);
  });

  it("gives an order its own receipt line", () => {
    expect(receiptLines([{ tool: "placeSupplierOrder", output: { status: "ordered", orderId: "ST-1", supplier: "Sharma Traders", total: "₹1,300", deliverySlot: "Sat" } }])).toEqual([
      "🚚 Order ST-1 to Sharma Traders: ₹1,300 · delivery Sat",
    ]);
  });
});


describe("askWholesaler", () => {
  /** A wholesaler whose order desk answers in words, and sometimes with a quote. */
  class TalkingSupplier extends FakeSupplier {
    questions: string[] = [];
    withQuote = false;
    async ask(question: string) {
      this.questions.push(question);
      const answer = this.withQuote ? "Minimum ke liye 25 kg chawal add kiya: total ₹1,300." : "Ghee abhi out of stock hai, agle hafte poochiye.";
      return { answer, quote: this.withQuote ? await this.quote([]) : undefined };
    }
  }

  it("passes the owner's question to the wholesaler's desk and brings back its answer", async () => {
    const supplier = new TalkingSupplier();
    const tools = createKhataTools(new MemoryStore(), "RCB general stores", { supplier });
    const out = await tools.askWholesaler.execute!({ question: "Ghee kab tak aayega?" }, ctx());
    expect(supplier.questions).toEqual(["Ghee kab tak aayega?"]);
    expect(out).toMatchObject({ status: "answered", supplier: "Sharma Traders", answer: "Ghee abhi out of stock hai, agle hafte poochiye." });
    expect(out).not.toHaveProperty("quoteId");
  });

  it("a quote the desk made can be ordered, after the owner's yes", async () => {
    const supplier = new TalkingSupplier();
    supplier.withQuote = true;
    const tools = createKhataTools(new MemoryStore(), "RCB general stores", { supplier });
    const out = await tools.askWholesaler.execute!({ question: "Minimum ke liye kya add karun?" }, ctx());
    expect(out).toMatchObject({ status: "quoted", total: "₹1,300", quoteId: QUOTE_ID });
    const messages: ModelMessage[] = [
      { role: "assistant", content: [{ type: "tool-call", toolCallId: "w1", toolName: "askWholesaler", input: {} }] },
      { role: "tool", content: [{ type: "tool-result", toolCallId: "w1", toolName: "askWholesaler", output: { type: "json", value: out as never } }] },
    ];
    expect(latestQuoteId(messages)).toBe(QUOTE_ID);
  });

  it("says so when the wholesaler only takes quotes and orders, or is down", async () => {
    const tools = createKhataTools(new MemoryStore(), "RCB", { supplier: new FakeSupplier() });
    expect(await tools.askWholesaler.execute!({ question: "Ghee hai?" }, ctx())).toMatchObject({ status: "not_supported" });
    const down = new TalkingSupplier();
    down.ask = async () => {
      throw new Error("fetch failed");
    };
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await createKhataTools(new MemoryStore(), "RCB", { supplier: down }).askWholesaler.execute!({ question: "Ghee hai?" }, ctx())).toMatchObject({
      status: "supplier_unavailable",
    });
    quiet.mockRestore();
  });
});

describe("supplierOrderStatus", () => {
  /** A wholesaler that tracks deliveries: on its way until deliveredAt is set. */
  class TrackingSupplier extends FakeSupplier {
    tracked: string[] = [];
    deliveredAt: string | null = null;
    async delivery({ orderId }: { orderId: string; quoteId: string; orderedAt: string }) {
      this.tracked.push(orderId);
      return this.deliveredAt
        ? { status: "delivered" as const, supplier: this.name, orderId, invoiceNo: "INV-1", lines: LINES, total: "₹1,300", totalPaise: 130_000, deliveredAt: this.deliveredAt }
        : { status: "on_the_way" as const, supplier: this.name, orderId, expectedAt: "2026-12-06T06:26:00Z", deliverySlot: "Sat 14 Nov, 10 am to 1 pm" };
    }
  }

  async function shopWithOrder(supplier: TrackingSupplier) {
    const store = new MemoryStore();
    await store.saveSupplierOrder({ ...(await supplier.order(QUOTE_ID)), quoteId: QUOTE_ID });
    store.supplierOrderTimes.set("ST-1A2B3C4D", { orderedAt: "2026-12-06T06:23:00Z" });
    return store;
  }

  it("says the order is on its way and when it is due, in India time", async () => {
    const supplier = new TrackingSupplier();
    const tools = createKhataTools(await shopWithOrder(supplier), "RCB", { supplier });
    const out = await tools.supplierOrderStatus.execute!({ item: "rice" }, ctx());
    expect(supplier.tracked).toEqual(["ST-1A2B3C4D"]);
    expect(out).toMatchObject({ status: "found", orders: [{ orderId: "ST-1A2B3C4D", status: "on_the_way", items: ["Sona Masoori Rice 25 kg"] }] });
    expect(JSON.stringify(out)).toMatch(/11:56/);
    expect(out).not.toHaveProperty("noOrderFor");
  });

  it("says when it came, once the wholesaler has delivered it", async () => {
    const supplier = new TrackingSupplier();
    supplier.deliveredAt = "2026-12-06T06:30:00Z";
    const out = await createKhataTools(await shopWithOrder(supplier), "RCB", { supplier }).supplierOrderStatus.execute!({}, ctx());
    expect(out).toMatchObject({ orders: [{ status: "delivered" }] });
    expect(JSON.stringify(out)).toMatch(/12:00/);
  });

  it("names the orders there are when none has the item, without blaming the wholesaler", async () => {
    const supplier = new TrackingSupplier();
    const out = await createKhataTools(await shopWithOrder(supplier), "RCB", { supplier }).supplierOrderStatus.execute!({ item: "ghee" }, ctx());
    expect(out).toMatchObject({ noOrderFor: "ghee", orders: [{ orderId: "ST-1A2B3C4D" }] });
  });

  it("speaks only of the order still to come, or the newest one, unless past orders are asked for", async () => {
    const supplier = new TrackingSupplier();
    const store = new MemoryStore();
    const order = await supplier.order(QUOTE_ID);
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
    const poha = [{ ...LINES[0]!, item: "Poha" }];
    const place = async (orderId: string, lines: typeof LINES, ordered: number, delivered?: number) => {
      await store.saveSupplierOrder({ ...order, orderId, lines, quoteId: QUOTE_ID });
      store.supplierOrderTimes.set(orderId, { orderedAt: hoursAgo(ordered), ...(delivered === undefined ? {} : { deliveredAt: hoursAgo(delivered) }) });
    };
    const status = async (input: { item?: string; pastOrders?: boolean }) => {
      const out = await createKhataTools(store, "RCB", { supplier }).supplierOrderStatus.execute!(input, ctx());
      return (out as { orders: { orderId: string }[] }).orders.map((o) => o.orderId);
    };
    await place("ST-LOST", LINES, 42 * 24); // six weeks old, its delivery never recorded
    await place("ST-POHA-1", poha, 16 * 24, 16 * 24 - 1);
    await place("ST-POHA-2", poha, 3, 2);
    expect(await status({})).toEqual(["ST-POHA-2"]);
    await place("ST-NEW", LINES, 0);
    expect(await status({})).toEqual(["ST-NEW"]);
    expect(await status({ item: "poha" })).toEqual(["ST-POHA-2"]);
    expect(await status({ pastOrders: true })).toEqual(["ST-NEW", "ST-POHA-2", "ST-POHA-1"]);
  });

  it("says there is no order when none was placed", async () => {
    const supplier = new TrackingSupplier();
    expect(await createKhataTools(new MemoryStore(), "RCB", { supplier }).supplierOrderStatus.execute!({}, ctx())).toMatchObject({ status: "no_orders" });
  });
});

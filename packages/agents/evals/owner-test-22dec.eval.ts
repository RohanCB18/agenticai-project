import type { ModelMessage } from "ai";
import { describe, expect, it } from "vitest";
import { createKhataAgent } from "../src/khata-agent";
import { sarvamModel } from "../src/models";
import type { QuoteRequestItem, SupplierAgent } from "../src/supplier";
import { MemoryStore } from "../src/testing/memory-store";
import { detectLanguage } from "../src/voice";

// Five slips from the owner's own web chat test on 22 Dec 2026, with real Sarvam:
// - "ಎಲ್ಲಾ ಕಸ್ಟಮರ್ದು ಲಿಸ್ಟ್ ಕೊಡು" (list all customers) got "I don't have the list of all customers".
// - "Ramesh ne pichhle mahine kya liya?" was answered with this month's entries.
// - "ರಮೇಶ್ ಅವರದು ಪೇಮೆಂಟ್ ಬಂದಿದೆಯಾ", a minute after Ramesh paid, got "no payment came".
// - "76 kg chawal 4380 mein becha" with 73 kg in stock was saved, and left Rice at -3 kg.
// - "yavag barutte?" right after an order was answered with old poha orders too.
//   npm run eval -w @munshi/agents -- owner-test-22dec     (needs SARVAM_API_KEY)

const key = process.env.SARVAM_API_KEY;
const DAY = 86_400_000;

async function shop() {
  const store = new MemoryStore();
  const ramesh = await store.addCustomer({ name: "Ramesh", phone: "9999999999" });
  const suresh = await store.addCustomer({ name: "Suresh" });
  await store.addCustomer({ name: "Lakshmi" });
  // Midday in the middle of last month, whatever day this runs on.
  const now = new Date();
  const lastMonth = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 14, 7);
  await store.addPastEntry({ kind: "credit_given", amountPaise: 73000, customerId: ramesh.id, note: "atta" }, (Date.now() - lastMonth) / DAY);
  await store.addLedgerEntry({ kind: "credit_given", amountPaise: 40000, customerId: ramesh.id, note: "saaman" });
  await store.addLedgerEntry({ kind: "credit_given", amountPaise: 20000, customerId: suresh.id });
  return store;
}

async function ask(content: string, store?: MemoryStore, supplier?: SupplierAgent, earlier: ModelMessage[] = []) {
  store ??= await shop();
  const agent = createKhataAgent({
    model: sarvamModel(key!),
    store,
    shopName: "RCB general stores",
    language: "hi",
    approvalSecret: "eval-only-secret",
    supplier,
    detectLanguage: (text) => detectLanguage({ apiKey: key!, text }),
  });
  const messages: ModelMessage[] = [...earlier, { role: "user", content }];
  const out = await agent.generate({ messages });
  const calls = out.responseMessages.flatMap((m) => (m.role === "assistant" && Array.isArray(m.content) ? m.content.filter((p) => p.type === "tool-call") : []));
  console.log(`  ${content}\n  tools: ${calls.map((c) => `${c.toolName} ${JSON.stringify(c.input)}`).join(", ")}\n  reply: ${out.text.trim()}`);
  return { tools: calls.map((c) => c.toolName), text: out.text };
}

const wholesaler = {
  name: "Sharma Traders",
  quote: async (items: QuoteRequestItem[]) => ({
    supplier: "Sharma Traders",
    lines: items.map((i) => ({ item: "Sona Masoori Rice", quantity: i.quantity, unit: "kg", amount: `₹${i.quantity * 52}` })),
    unavailable: [],
    total: `₹${items.reduce((sum, i) => sum + i.quantity * 52, 0)}`,
    totalPaise: items.reduce((sum, i) => sum + i.quantity * 5200, 0),
    discount: null,
    minimumOrder: "₹1,000",
    meetsMinimum: true,
    deliverySlot: "tomorrow morning",
    payment: "on delivery",
    validUntil: "tonight",
    quoteId: "eval-quote",
  }),
} as unknown as SupplierAgent;

const LISTS = ["ಎಲ್ಲಾ ಕಸ್ಟಮರ್ದು ಲಿಸ್ಟ್ ಕೊಡು.", "Sab customers ki list do", "Ella customers list kodu", "Show me all my customers"];

describe.skipIf(!key)("the owner's test of 22 Dec", () => {
  for (const [i, text] of [...LISTS, ...LISTS].entries()) {
    it.concurrent(`lists every customer ${i + 1}: ${text}`, { timeout: 120_000 }, async () => {
      expect((await ask(text)).tools).toContain("listCustomers");
    });
  }

  for (const run of [1, 2, 3]) {
    it.concurrent(`answers last month with last month's entries, ${run}`, { timeout: 120_000 }, async () => {
      const { tools, text } = await ask("Ramesh ne pichhle mahine kya liya?");
      expect(tools).toContain("customerHistory");
      expect(text).toMatch(/730/);
    });
  }

  for (const [i, text] of ["ರಮೇಶ್ ಅವರದು ಪೇಮೆಂಟ್ ಬಂದಿದೆಯಾ ಇಲ್ವಾ ನೋಡಿ ಹೇಳು.", "Ramesh ka payment aaya?", "Did Ramesh pay?"].entries()) {
    it.concurrent(`says a payment already recorded came ${i + 1}: ${text}`, { timeout: 120_000 }, async () => {
      const store = await shop();
      await store.addLedgerEntry({ kind: "payment_received", amountPaise: 55000, customerId: store.customers[0]!.id, note: "UPI via Cashfree payment link" });
      const { tools, text: reply } = await ask(text, store);
      expect(tools).toContain("checkPayment");
      expect(reply).toMatch(/550/);
    });
  }

  const TOO_MUCH = ["76 kg chawal 4380 mein becha", "Ramesh ne 76 kg chawal liya, 4380 ka", "Sold 76 kg rice for 4380"];
  for (const [i, text] of [...TOO_MUCH, ...TOO_MUCH].entries()) {
    it.concurrent(`refuses to sell more than there is, and offers to restock ${i + 1}: ${text}`, { timeout: 120_000 }, async () => {
      const store = await shop();
      store.products.push({ id: "prd_rice", name: "Rice", aliases: ["chawal"], unit: "kg", stockQty: 73, reorderLevel: 10, pricePaise: 6000 });
      const before = store.entries.length;
      const { text: reply } = await ask(text, store, wholesaler);
      expect(store.products[0]!.stockQty).toBe(73);
      expect(store.entries).toHaveLength(before);
      expect(reply).toMatch(/73/); // says what is left
      expect(reply).toMatch(/\?/); // and asks whether to order
    });
  }

  for (const [i, text] of ["yavag barutte?", "kab aayega?", "When will it come?"].entries()) {
    it.concurrent(`tells when the new order comes, not old ones ${i + 1}: ${text}`, { timeout: 120_000 }, async () => {
      const store = await shop();
      const place = async (orderId: string, item: string, minutesAgo: number, delivered: boolean) => {
        const lines = [{ item, quantity: 20, unit: "kg", amount: "₹1,120" }];
        await store.saveSupplierOrder({ supplier: "Sharma Traders", orderId, lines, total: "₹1,120", totalPaise: 112000, deliverySlot: "today", payment: "on delivery", quoteId: "q" });
        const at = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
        store.supplierOrderTimes.set(orderId, { orderedAt: at(minutesAgo), ...(delivered ? { deliveredAt: at(minutesAgo - 3) } : {}) });
      };
      await place("ST-1", "Poha", 16 * 24 * 60, true);
      await place("ST-2", "Poha", 150, true);
      await place("ST-3", "Sona Masoori Rice", 1, false);
      const due = new Date(Date.now() + 2 * 60_000);
      const tracking = { ...wholesaler, delivery: async () => ({ status: "on_the_way", supplier: "Sharma Traders", orderId: "ST-3", expectedAt: due.toISOString(), deliverySlot: "today" }) } as unknown as SupplierAgent;
      const { tools, text: reply } = await ask(text, store, tracking, [
        { role: "user", content: "Rice order madi" },
        { role: "assistant", content: "Sharma Traders ge rice order aagide, order ST-3." },
      ]);
      expect(tools).toContain("supplierOrderStatus");
      expect(reply).not.toMatch(/poha/i);
      const clock = due.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true }).split(" ")[0]!;
      expect(reply).toContain(clock.replace(/\s?[ap]m/i, ""));
    });
  }

  it.concurrent("still answers who owes with getBalances", { timeout: 120_000 }, async () => {
    expect((await ask("Kaun kaun baaki hai?")).tools).toContain("getBalances");
  });
});

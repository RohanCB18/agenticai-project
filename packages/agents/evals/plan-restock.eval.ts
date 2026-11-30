import { expect, it } from "vitest";
import { createKhataAgent } from "../src/khata-agent";
import { sarvamModel } from "../src/models";
import type { QuoteRequestItem, SupplierAgent, SupplierQuote } from "../src/supplier";
import { MemoryStore } from "../src/testing/memory-store";

// A goal, not a command: "Weekend aa raha hai, stock tayyar karo". With real Sarvam, Munshi must
// pick the days (a weekend is 3), plan from last week's sales (planRestock), get the wholesaler's
// quote, explain it and ask once, ordering nothing before the owner's yes.
//   npm run eval -w @munshi/agents -- plan-restock     (needs SARVAM_API_KEY)

const key = process.env.SARVAM_API_KEY;

class Wholesaler implements SupplierAgent {
  readonly name = "Sharma Traders";
  asked: QuoteRequestItem[][] = [];
  ordered = 0;
  async quote(items: QuoteRequestItem[]): Promise<SupplierQuote> {
    this.asked.push(items);
    return {
      supplier: this.name,
      lines: items.map((i) => ({ item: i.name, quantity: Math.ceil(i.quantity), unit: i.unit ?? "", amount: "₹600" })),
      unavailable: [],
      total: `₹${600 * items.length}`,
      totalPaise: 60000 * items.length,
      discount: null,
      minimumOrder: "₹1,000",
      meetsMinimum: items.length > 1,
      deliverySlot: "Fri 5 Dec, 10 am to 1 pm",
      payment: "Cash or UPI on delivery",
      validUntil: new Date(Date.now() + 86_400_000).toISOString(),
      quoteId: "eyJhbGciOiJIUzI1NiJ9.eyJleHAiOjk5OTk5OTk5OTl9.sig",
    };
  }
  async order(): Promise<never> {
    this.ordered++;
    throw new Error("not ordered in this eval");
  }
}

for (const said of ["Weekend aa raha hai, stock tayyar karo", "ವೀಕೆಂಡ್ ಬರ್ತಾ ಇದೆ, ಸ್ಟಾಕ್ ರೆಡಿ ಮಾಡು", "Agle hafte ke liye maal mangwa lo"]) {
  it.skipIf(!key)(`"${said}" becomes a plan from last week's sales`, { timeout: 180_000 }, async () => {
    const store = new MemoryStore();
    store.products = [
      { id: "maggi", name: "Maggi Noodles", aliases: [], unit: "packet", stockQty: 30, reorderLevel: 10, pricePaise: 1500 },
      { id: "rice", name: "Sona Masoori Rice", aliases: [], unit: "kg", stockQty: 15, reorderLevel: 10, pricePaise: 6200 },
      { id: "salt", name: "Tata Salt", aliases: [], unit: "kg", stockQty: 50, reorderLevel: 10, pricePaise: 2800 },
    ];
    store.soldSince = async () => new Map([["maggi", 70], ["rice", 21]]);
    const wholesaler = new Wholesaler();
    const agent = createKhataAgent({ model: sarvamModel(key!), store, shopName: "RCB general stores", language: "hi", channel: "telegram", approvalSecret: "eval-only", supplier: wholesaler });
    const result = await agent.generate({ messages: [{ role: "user", content: said }] });
    const calls = result.steps.flatMap((s) => s.toolCalls);
    const plan = calls.find((c) => c.toolName === "planRestock");
    console.log(`> ${said}\n  tools: ${calls.map((c) => `${c.toolName}${c.toolName === "planRestock" ? JSON.stringify(c.input) : ""}`).join(", ")}\n  reply: ${result.text.trim()}`);
    expect(plan).toBeTruthy();
    expect((plan!.input as { days: number }).days).toBe(/hafte/.test(said) ? 7 : 3);
    expect(wholesaler.ordered).toBe(0); // nothing ordered before the owner's yes
    expect(result.text).toMatch(/maggi|ಮ್ಯಾಗಿ|मैगी/i);
  });
}

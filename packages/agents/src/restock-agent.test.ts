import type { LanguageModelV4CallOptions, LanguageModelV4GenerateResult } from "@ai-sdk/provider";
import type { ModelMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { NOW, SCENARIOS, ScenarioWholesaler } from "../evals/restock-scenarios";
import { lowProducts, restockAdviceText } from "./restock";
import { mostToOrder, runRestockAgent, trimmed, unsupportedNumbers, withReview } from "./restock-agent";
import type { MemoryStore } from "./testing/memory-store";

// The loop and its checks with a scripted model. How well real Sarvam decides is measured apart, on
// the same shops (evals/restock-scenarios.ts).

const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 5, text: 5, reasoning: undefined } };
let calls = 0;
const call = (...tools: [name: string, input: object][]): LanguageModelV4GenerateResult => ({
  content: tools.map(([toolName, input]) => ({ type: "tool-call", toolCallId: `call_${++calls}`, toolName, input: JSON.stringify(input) })),
  finishReason: { unified: "tool-calls", raw: undefined },
  usage,
  warnings: [],
});
const words = (text: string): LanguageModelV4GenerateResult => ({ content: [{ type: "text", text }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] });
const look = (product: string) => call(["productFacts", { products: [product] }], ["ordersOnTheWay", {}], ["ownerNotes", { about: product }]);
const decide = (...items: [product: string, quantity: number, why: string, notes?: { extraNeeded?: number; ownerSaidNo?: boolean }][]) =>
  call(["decide", { items: items.map(([product, quantity, why, notes]) => ({ product, why, quantity, ownerSaidNo: false, extraNeeded: 0, ...notes })) }]);

const shop = (name: string) => SCENARIOS.find((s) => s.name.startsWith(name))!.store();

async function run(store: MemoryStore, steps: LanguageModelV4GenerateResult[], wholesaler = new ScenarioWholesaler()) {
  let i = 0;
  const seen: LanguageModelV4CallOptions[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      seen.push(options);
      return steps[Math.min(i++, steps.length - 1)]!;
    },
  });
  const quoted: string[] = [];
  const quote = wholesaler.quote.bind(wholesaler);
  wholesaler.quote = async (items) => {
    quoted.push(items.map((it) => `${it.name} ${it.quantity}`).join(", "));
    return quote(items);
  };
  const low = lowProducts(store.products);
  const advice = await runRestockAgent({ model, store, supplier: wholesaler, shopName: "RCB general stores", low, now: NOW });
  return { advice, low, quoted, seen, rounds: i };
}
const toolsIn = (options: LanguageModelV4CallOptions) => (options.tools ?? []).map((t) => t.name).sort();

describe("the restock agent", () => {
  it("looks around first, then decides, and orders exactly what it decided at the wholesaler's price", async () => {
    const { advice, quoted, seen } = await run(shop("fast seller"), [look("Rice"), decide(["Rice", 63, "Sells 9 kg a day and only 1.1 days are left."])]);
    expect(toolsIn(seen[0]!)).toEqual(["ordersOnTheWay", "ownerNotes", "productFacts"]); // no deciding before looking
    expect(toolsIn(seen[1]!)).toContain("decide");
    expect(quoted).toEqual(["Rice 63"]);
    expect(advice).toMatchObject({ action: "order", rounds: 2, sentBack: 0, trail: ["sales", "orders on the way", "your notes", "quote"] });
    expect(advice!.quote!.lines).toMatchObject([{ requested: "Rice", quantity: 75, amount: "₹3,900" }]);
    expect(advice!.order.map((o) => o.why)).toEqual(["Sells 9 kg a day and only 1.1 days are left."]);
  });

  it("can look at each thing only so often, so it can't go round in circles", async () => {
    const { seen } = await run(shop("fast seller"), [look("Rice"), call(["runningLowNext", {}]), call(["getQuote", { items: [{ product: "Rice", quantity: 50 }] }]), call(["getQuote", { items: [{ product: "Rice", quantity: 75 }] }]), decide(["Rice", 63, "Sells 9 kg a day."])]);
    expect(toolsIn(seen[4]!)).toEqual(["askWholesaler", "decide"]);
  });

  it("waits for what is already on its way, whatever it was asked to order", async () => {
    const { advice, quoted, low } = await run(shop("already ordered"), [look("Poha"), decide(["Poha", 20, "Sells 1 kg a day."])]);
    expect(quoted).toEqual([]);
    expect(advice).toMatchObject({ action: "wait", quote: null, order: [], left: [{ why: "20 kg is already on its way." }] });
    const text = restockAdviceText(low, advice!, null);
    expect(text).toContain("I'd wait for now");
    expect(text).toContain("• Poha: 20 kg is already on its way.");
  });

  it("sends back a plan that leaves out what is about to run out, saying what to change", async () => {
    const why = "Sells 9 kg a day and only 1.1 days are left.";
    const { advice, seen } = await run(shop("fast seller"), [look("Rice"), decide(["Rice", 0, why]), decide(["Rice", 63, why])]);
    expect(advice).toMatchObject({ action: "order", sentBack: 1 });
    const last = JSON.stringify(seen[2]!.prompt);
    expect(last).toContain("Rice runs out in about 1.1 days and not enough is on its way. Its quantity can't be 0: make it 63 kg or more.");
    expect(last).not.toContain('"toolName":"decide"'); // not its own rejected plan, which Sarvam copied
  });

  it("goes by the owner's word over the shelf's", async () => {
    const { advice, quoted } = await run(shop("not wanted and sold out"), [
      look("Lifebuoy Soap"),
      decide(["Lifebuoy Soap", 0, "Switching to Dettol.", { ownerSaidNo: true }], ["Rice", 29, "Sells 4 kg a day, so 2.3 days are left."]),
    ]);
    expect(quoted).toEqual(["Rice 29"]);
    expect(advice!.left.map((l) => [l.product.name, l.why])).toEqual([["Lifebuoy Soap", "Switching to Dettol."]]);
  });

  it("doesn't take the owner's word from the agent when the owner never said it", async () => {
    const { advice } = await run(shop("sold out"), [look("Rice"), decide(["Rice", 0, "The owner doesn't want rice.", { ownerSaidNo: true }])]);
    expect(advice).toBeNull();
  });

  it("can't order under the wholesaler's minimum, and is told what could be added", async () => {
    const maggi = ["Maggi Noodles", 22, "Sells 3 packets a day, so 3 days are left."] as [string, number, string];
    const { advice, seen } = await run(shop("under the minimum: 48"), [look("Maggi"), decide(maggi), decide(maggi, ["Poha", 10, "Next to run low, with 12 days left."])]);
    expect(JSON.stringify(seen[2]!.prompt)).toContain("under the wholesaler's minimum of ₹1,000");
    expect(JSON.stringify(seen[2]!.prompt)).toContain("add Poha 10 kg (not low yet, but next: about 12 days left)");
    expect(advice!.quote).toMatchObject({ total: "₹1,136", meetsMinimum: true });
  });

  it("drops an extra the minimum doesn't need, and anything that isn't running low", async () => {
    const { advice, quoted } = await run(shop("under the minimum: 48"), [
      look("Maggi"),
      decide(["Maggi Noodles", 22, "3 days are left."], ["Poha", 10, "12 days are left."], ["Sugar", 10, "Next to run low."], ["Toor Dal", 50, "Good to have."]),
    ]);
    expect(quoted).toEqual(["Maggi Noodles 22, Poha 10, Sugar 10", "Maggi Noodles 22, Poha 10"]);
    expect(advice!.order.map((o) => o.product.name)).toEqual(["Maggi Noodles", "Poha"]);
  });

  it("reaches the minimum with more of what sells, not with dear goods that can wait or goods that don't sell", async () => {
    const rava = (quantity: number) => ["Rava", quantity, "Sells 1.3 kg a day, so 2.3 days are left."] as [string, number, string];
    const { advice, seen, quoted } = await run(shop("under the minimum, next to dear"), [
      look("Rava"),
      decide(rava(16), ["Amul Ghee", 12, "Next to run low."], ["Brown Bread", 12, "Next to run low."]),
      decide(rava(23)),
    ]);
    const told = JSON.stringify(seen[2]!.prompt);
    expect(told).toContain("Do one of these, and keep the rest: make Rava 23 kg, which lasts about 20 days.");
    expect(told).not.toContain("add Amul Ghee");
    expect(quoted).toEqual(["Rava 16, Amul Ghee 12", "Rava 16", "Rava 23"]);
    expect(advice).toMatchObject({ action: "order", sentBack: 1, quote: { total: "₹1,320" }, order: [{ product: { name: "Rava" } }] });
  });

  it("leaves out every extra the order doesn't need, not only one", async () => {
    const { advice } = await run(shop("under the minimum, next to dear"), [
      look("Rava"),
      decide(["Rava", 30, "2.3 days are left."], ["Amul Ghee", 12, "Next to run low."], ["Surf Excel", 10, "Next to run low."], ["Brown Bread", 12, "Next to run low."]),
    ]);
    expect(advice!.order.map((o) => o.product.name)).toEqual(["Rava"]);
  });

  it("waits when something low still lasts for weeks, and says so in the records' words", async () => {
    const { advice, quoted } = await run(shop("low, but three weeks"), [look("Surf Excel"), decide(["Surf Excel", 10, "Below its alert level, so it needs restocking."])]);
    expect(quoted).toEqual([]);
    expect(advice).toMatchObject({ action: "wait", sentBack: 0, left: [{ why: "Sells 0.4 kg a day, so about 21 days are left." }] });
  });

  it("still orders it when the owner's notes ask for more", async () => {
    const { advice } = await run(shop("low, but three weeks"), [look("Surf Excel"), decide(["Surf Excel", 10, "Sells 0.4 kg a day.", { extraNeeded: 10 }])]);
    expect(advice).toMatchObject({ action: "order", order: [{ product: { name: "Surf Excel" } }] });
  });

  it("doesn't put something down to the minimum when the rest had reached it", async () => {
    const reason = "12 days of stock are left, and adding to meet the wholesaler minimum with Maggi.";
    const why = async (packs: number) => (await run(shop("under the minimum: 48"), [look("Maggi"), decide(["Maggi Noodles", packs, "3 days are left."], ["Poha", 10, reason])])).advice?.order[1]?.why;
    expect(await why(96)).toBe("12 days of stock are left.");
    expect(await why(22)).toBe(reason);
  });

  it("says when something that could wait was added for the minimum", async () => {
    const { advice } = await run(shop("under the minimum: 48"), [look("Maggi"), decide(["Maggi Noodles", 22, "3 days are left."], ["Sugar", 12, "Next to run low."])]);
    expect(advice!.order.map((o) => o.why)).toEqual(["3 days are left.", "Sells 0.4 kg a day, so about 44 days are left. Added to reach the wholesaler's ₹1,000 minimum."]);
  });

  it("can't fill the shop with a misread number", async () => {
    const { quoted } = await run(shop("a regular"), [look("Rice"), decide(["Rice", 5000, "Sells 1 kg a day."])]);
    expect(quoted).toEqual(["Rice 50"]);
  });

  it("adds a regular's order to the usual sales itself, since the model adds up badly", async () => {
    const { advice, quoted } = await run(shop("a regular"), [look("Rice"), decide(["Rice", 25, "Sells 1 kg a day, plus Fatima takes 30 kg every Saturday.", { extraNeeded: 30 }])]);
    expect(quoted).toEqual(["Rice 37"]);
    expect(advice!.order[0]!.why).toBe("Sells 1 kg a day, plus Fatima takes 30 kg every Saturday.");
  });

  it("is asked once about a quantity in the owner's notes that its plan passes over", async () => {
    const plain = decide(["Rice", 7, "Sells 1 kg a day, so 10 days are left."]);
    const heeded = await run(shop("a regular"), [look("Rice"), plain, decide(["Rice", 7, "Fatima takes 30 kg every Saturday.", { extraNeeded: 30 }])]);
    expect(JSON.stringify(heeded.seen[2]!.prompt)).toContain("Fatima takes 30 kg rice every Saturday");
    expect(heeded.quoted).toEqual(["Rice 37"]);
    const unmoved = await run(shop("a regular"), [look("Rice"), plain]);
    expect(unmoved).toMatchObject({ quoted: ["Rice 7"], advice: { sentBack: 1 } });
  });

  it("orders at least what a week needs, however little it asks for", async () => {
    expect((await run(shop("fast seller"), [look("Rice"), decide(["Rice", 1, "Sells 9 kg a day."])])).quoted).toEqual(["Rice 63"]);
  });

  it("never sends a plan back over its wording: what the records don't say is cut or put in their words", async () => {
    const { advice } = await run(shop("plain"), [
      look("Sugar"),
      decide(["Sugar", 25, "Sells 45 kg a day."], ["Poha", 10, "Sells 1 kg a day, so usualOrder of 3 kg covers a week."]),
    ]);
    expect(advice).toMatchObject({ sentBack: 0, order: [{ why: "Sells 2 kg a day, so about 4 days are left." }, { why: "Sells 1 kg a day." }] });
    const late = await run(shop("fast seller"), [look("Rice"), decide(["Rice", 63, "Sells 9 kg a day, so it will run out before Thursday's delivery."])]);
    expect(late.advice!.order[0]!.why).toBe("Sells 9 kg a day.");
  });

  it("starts over once when the model answers in words or loses the thread", async () => {
    const good = [look("Rice"), decide(["Rice", 63, "Sells 9 kg a day."])];
    expect((await run(shop("fast seller"), [words("I would order rice."), ...good])).advice).toMatchObject({ action: "order" });
    const cutOff = { ...call(["getQuote", { items: [{ product: "Rice", quantity: 31 }] }]), finishReason: { unified: "length" as const, raw: undefined } };
    expect((await run(shop("fast seller"), [look("Rice"), cutOff, ...good])).advice).toMatchObject({ action: "order", trail: ["sales", "orders on the way", "your notes", "quote"] });
    await expect(run(shop("fast seller"), [words("I would order rice.")])).rejects.toThrow("tool call");
  });

  it("gives up, for the fixed rule to take over, when no plan passes or the wholesaler doesn't answer", async () => {
    expect((await run(shop("fast seller"), [look("Rice"), decide(["Rice", 0, "Enough for now."])])).advice).toBeNull();
    const down = new ScenarioWholesaler();
    down.quote = async () => {
      throw new Error("connection refused");
    };
    const { advice, rounds } = await run(shop("fast seller"), [look("Rice"), decide(["Rice", 63, "Sells 9 kg a day."])], down);
    expect(advice).toBeNull();
    expect(rounds).toBe(2); // it doesn't keep asking a wholesaler that is down
  });

  it("never tells the wholesaler about the shop's customers", async () => {
    const store = shop("fast seller");
    store.customers = [{ id: "c1", name: "Fatima", aliases: [] } as unknown as (typeof store.customers)[number]];
    const wholesaler = new ScenarioWholesaler();
    const questions: string[] = [];
    wholesaler.ask = async (question) => {
      questions.push(question);
      return { answer: "Yes." };
    };
    await run(store, [look("Rice"), call(["askWholesaler", { question: "Can you send 30 kg rice for Fatima by Saturday?" }]), decide(["Rice", 63, "Sells 9 kg a day."])], wholesaler);
    expect(questions).toEqual([]);
  });
});

describe("its checks", () => {
  it("allows rounding, and nothing else that isn't in the records", () => {
    expect(unsupportedNumbers("Sells 3.7 kg a day, about 4, ₹1,300", [3.71, 1300])).toEqual([]);
    expect(unsupportedNumbers("Sells 45 kg a day", [4, 5, 4.5])).toEqual([45]);
  });

  it("cuts a reason back to what is true", () => {
    const short = (reason: string) => !/29|next delivery/.test(reason);
    expect(trimmed("Sells 4 kg a day and 2.3 days are left.", short)).toBe("Sells 4 kg a day and 2.3 days are left.");
    expect(trimmed("Sells 4 kg a day, and 2.3 days are left, so 29 kg is needed.", short)).toBe("Sells 4 kg a day, and 2.3 days are left.");
    expect(trimmed("Runs out before the next delivery.", short)).toBeNull();
    expect(trimmed("", () => false)).toBeNull();
  });

  it("caps an order by sales or alert level, whichever is more", () => {
    const p = { id: "r", name: "Rice", aliases: [], unit: "kg", stockQty: 10, reorderLevel: 10, pricePaise: null };
    expect(mostToOrder(p, 0)).toBe(50);
    expect(mostToOrder(p, 9)).toBe(280);
  });

  it("shows only the latest review, and keeps what the tools said", () => {
    const part = (toolName: string) => ({ type: "tool-call" as const, toolCallId: toolName, toolName, input: {} });
    const result = (toolName: string) => ({ type: "tool-result" as const, toolCallId: toolName, toolName, output: { type: "text" as const, value: "x" } });
    const messages: ModelMessage[] = [
      { role: "user", content: "These just ran low" },
      { role: "assistant", content: [part("productFacts")] },
      { role: "tool", content: [result("productFacts")] },
      { role: "assistant", content: [part("decide")] },
      { role: "tool", content: [result("decide")] },
    ];
    const once = withReview(messages, ["first"]);
    expect(once.map((m) => m.role)).toEqual(["user", "assistant", "tool", "user"]);
    const twice = withReview([...once, ...messages.slice(3)], ["second"]);
    expect(twice).toHaveLength(4);
    expect(twice[3]!.content).toContain("- second");
    expect(withReview(messages, [])).toBe(messages);
  });
});

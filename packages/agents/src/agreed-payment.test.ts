import type { ModelMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it } from "vitest";
import { agreedPayment } from "./agreed-payment";
import { createKhataAgent } from "./khata-agent";
import { MemoryStore } from "./testing/memory-store";
import { approvalResponse, pendingApprovals } from "./threads";

// The owner's chat of 23 Dec 2026: "₹5,762.40 pay karun?" "haan" got "payment ka tool nahi hai".

let store: MemoryStore;
const order = (orderId: string, totalPaise: number) =>
  store.saveSupplierOrder({ supplier: "Sharma Traders", orderId, lines: [], total: "", totalPaise, deliverySlot: "today", payment: "", quoteId: "q" });

beforeEach(async () => {
  store = new MemoryStore();
  store.suppliers = [{ id: "sup_1", name: "SHARMA TRADERS", aliases: [], account: "UPI su•••@upi", verified: true }];
  await order("ST-1", 1747200);
  await order("ST-2", 576240);
});

const used = (toolName: string, value: object): ModelMessage[] => [
  { role: "assistant", content: [{ type: "tool-call", toolCallId: "c1", toolName, input: {} }] },
  { role: "tool", content: [{ type: "tool-result", toolCallId: "c1", toolName, output: { type: "json", value: value as never } }] },
];
const placed = used("placeSupplierOrder", { status: "ordered", supplier: "Sharma Traders", total: "₹5,762.40", paid: false });
const dues = (more: object = {}) => used("supplierDues", { status: "dues", supplier: "SHARMA TRADERS", totalDue: "₹23,234.40", ...more });
const chat = (did: ModelMessage[], question: string, answer: string): ModelMessage[] => [
  { role: "user", content: "haan" },
  ...did,
  { role: "assistant", content: question },
  { role: "user", content: answer },
];
const QUESTION = "Order place ho gaya hai. Aaj delivery sigutte. Iga Sharma Traders ge ₹5,762.40 pay karun?";

describe("agreedPayment", () => {
  it("is the amount in Munshi's question, for a yes in any language", async () => {
    for (const yes of ["haan", "Haan ji", "yes", "ok", "howdu", "हाँ", "ಹೌದು", "haan pay karo"]) {
      expect(await agreedPayment(store, chat(placed, QUESTION, yes)), yes).toEqual({ supplierName: "SHARMA TRADERS", amount: 5762.4 });
    }
    expect(await agreedPayment(store, chat(dues(), "Poora ₹23,234.40 bhejun?", "haan"))).toEqual({ supplierName: "SHARMA TRADERS", amount: 23234.4 });
    expect(await agreedPayment(store, chat(dues({ ownerAsked: "₹100" }), "UPI su•••@upi pe jayega. ₹100 bhejun?", "haan"))).toEqual({ supplierName: "SHARMA TRADERS", amount: 100 });
  });

  it("takes the amount from the tool when the question leaves it out", async () => {
    expect(await agreedPayment(store, chat(placed, "Order ho gaya, ₹5,762.40 ka. Abhi payment kar doon?", "haan"))).toMatchObject({ amount: 5762.4 });
    expect(await agreedPayment(store, chat(dues({ ownerAsked: "₹100" }), "UPI pe jayega. Bhejun?", "haan"))).toMatchObject({ amount: 100 });
  });

  it("is nothing when there is any doubt", async () => {
    for (const no of ["nahi", "haan par baad mein karna hai", "haan nahi", "kitna?", "50 kg chawal mangwao"]) expect(await agreedPayment(store, chat(placed, QUESTION, no)), no).toBeNull();
    expect(await agreedPayment(store, chat(placed, "Aur kuch mangwana hai?", "haan"))).toBeNull(); // not about paying
    expect(await agreedPayment(store, chat(used("askSupplierQuote", { status: "quoted", supplier: "Sharma Traders", total: "₹5,762.40" }), "₹5,762.40 ka payment delivery pe. Order karun?", "haan"))).toBeNull();
    expect(await agreedPayment(store, chat(placed, "₹9,999 pay karun?", "haan"))).toBeNull(); // nobody owes that
    expect(await agreedPayment(store, chat(used("getBalances", { status: "ok" }), "Ramesh ko ₹5,762.40 ka payment link bhejun?", "haan"))).toBeNull();
    store.suppliers[0]!.verified = false;
    expect(await agreedPayment(store, chat(placed, QUESTION, "haan"))).toBeNull();
  });
});

describe("the owner's yes to a supplier payment", () => {
  const talk = async (messages: ModelMessage[]) => {
    // A model that does what the live one did, if it is ever asked.
    const model = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: "text", text: "Yahan supplier payment ka tool nahi hai." }],
        finishReason: { unified: "stop", raw: undefined },
        usage: { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } },
        warnings: [],
      }),
    });
    const routes: string[] = [];
    const agent = createKhataAgent({ model, store, shopName: "T", language: "hi", approvalSecret: "test-secret", onRoute: (r) => routes.push(`${r.desk} ${r.by}`) });
    return { model, routes, agent };
  };

  it("brings up the payment button without asking the model, and pays only once it is pressed", async () => {
    const messages = chat(placed, QUESTION, "haan");
    const { model, routes, agent } = await talk(messages);
    const asked = await agent.generate({ messages });
    expect(model.doGenerateCalls).toHaveLength(0);
    expect(routes).toEqual(["stock agreed"]);
    const thread = [...messages, ...asked.responseMessages];
    const [button] = pendingApprovals(thread);
    expect(button).toMatchObject({ toolName: "paySupplier", input: { supplierName: "SHARMA TRADERS", amount: 5762.4 } });
    expect(store.payouts).toHaveLength(0);

    await agent.generate({ messages: [...thread, approvalResponse(button!.approvalId, true)] });
    expect(model.doGenerateCalls).toHaveLength(1); // only to say how it went,
    expect(model.doGenerateCalls[0]!.tools ?? []).toEqual([]); // with nothing left to do
    expect(store.payouts).toMatchObject([{ amountPaise: 576240, supplierOrderId: "ST-2" }]);
  });

  it("does so in the web chat's stream too", async () => {
    const messages = chat(placed, QUESTION, "haan");
    const { model, agent } = await talk(messages);
    const result = await agent.stream({ messages });
    const parts: string[] = [];
    for await (const part of result.fullStream) parts.push(part.type);
    expect(parts).toContain("tool-approval-request");
    expect(parts).not.toContain("error");
    expect(model.doStreamCalls).toHaveLength(0);
  });

  it("works on the next yes after an old wrong 'no tool' reply", async () => {
    const messages: ModelMessage[] = [...chat(placed, QUESTION, "haan"), { role: "assistant", content: [{ type: "reasoning", text: "I have no tool" }, { type: "text", text: "Payment karne ke liye yahan supplier payment ka tool nahi hai." }] }, { role: "user", content: "haan" }];
    const { agent } = await talk(messages);
    const asked = await agent.generate({ messages });
    expect(pendingApprovals([...messages, ...asked.responseMessages])[0]).toMatchObject({ toolName: "paySupplier" });
  });
});

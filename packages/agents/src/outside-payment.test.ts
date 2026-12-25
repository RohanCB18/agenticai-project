import type { LanguageModelV4CallOptions, LanguageModelV4GenerateResult } from "@ai-sdk/provider";
import type { ModelMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { createKhataAgent } from "./khata-agent";
import { findMentions } from "./mentions";
import { ALREADY_PAID_NOTE, alreadyPaidNote, alreadyPaidSupplier, savesAtOnce, saysMoneyGiven } from "./outside-payment";
import { MemoryStore } from "./testing/memory-store";

describe("saysMoneyGiven", () => {
  it.each([
    "Sharma Traders ko 500 cash diye",
    "Sharma Traders ko 500 diye",
    "Sharma Traders ko ₹500 de diya hai",
    "maine Sharma Traders ko 500 gpay se bhej diye",
    "Raju ne Sharma Traders ko 500 diye",
    "Sharma Traders ko 500 cash diye, ab kitna baaki hai?",
    "Sharma Traders ko 500 cash diye ab kitna dena hai",
    "Sharma Traders ko 500 cash diye, likh do",
    "is mahine Sharma Traders ko 5000 diye the, entry kar do",
    "Sharma Traders ko cash de diya",
    "Sharma Traders ko payment kar diya",
    "Sharma Traders ka payment ho gaya, 500 cash",
    "nahi, cash de diya",
    "nahi cash de diya",
    "paid Sharma Traders 500 in cash",
    "I gave 500 cash to Sharma Traders",
    "Sharma Traders ge 500 cash kotte",
    "Sharma Traders ge 500 kottidini",
    "शर्मा ट्रेडर्स को 500 कैश दिए",
    "शर्मा ट्रेडर्स को 500 रुपये दे दिए हैं",
    "ಶರ್ಮಾ ಟ್ರೇಡರ್ಸ್ ಗೆ 500 ಕ್ಯಾಶ್ ಕೊಟ್ಟೆ",
    "Sharma Traders ku 500 koduthen",
    "ಶರ್ಮಾ ಟ್ರೇಡರ್ಸ್‌ಗೆ 500 ಕೊಟ್ಟಿದ್ದೇನೆ",
    "Sharma Traders ko paanch sau diye", // a voice note may spell it out
    "Sharma Traders ko 500 diye aur Gupta ko 300 diye",
    "Sharma Traders ko 500 mat bhejo, cash diye the",
    "don't send it, I paid him in cash",
  ])("yes: %s", (text) => expect(saysMoneyGiven(text)).toBe(true));

  it.each([
    // About an entry already made, or money lent
    "Sharma Traders ko 500 diye the wo delete karo",
    "Sharma Traders ko 500 diye the, galat likha hai",
    "Sharma ko 500 udhaar diya",
    "Sharma Traders ko 500 ki jagah 400 diye the",
    // Asking Munshi to pay
    "Sharma Traders ko 500 bhej do",
    "Sharma Traders ko 500 de do",
    "Sharma Traders ko 100 rupaye payment kar do",
    "Sharma Traders ko payment karo",
    "Sharma Traders ko 500 diye, 1000 aur bhej do",
    "Sharma Traders ko 500 dene hain",
    "Sharma Traders ko 500 de diye jayen",
    "pay Sharma Traders 500",
    "Sharma Traders should be paid 500",
    "Sharma Traders ge 500 kodi",
    "Sharma Traders ge 500 kottu bidi",
    "शर्मा ट्रेडर्स को 500 भेज दो",
    "ಶರ್ಮಾ ಟ್ರೇಡರ್ಸ್ ಗೆ 500 ಕಳಿಸಿ",
    // Asking whether it was paid
    "Sharma Traders ko 500 diye kya",
    "Sharma Traders ko 500 diye?",
    "Sharma Traders ko payment kar diya?",
    "Sharma Traders ko kitna diya",
    "Sharma Traders ko kab 500 diye the",
    "did I pay Sharma Traders 500",
    "sharma traders ko abhi total kitna dena hai",
    // Not given, or a correction
    "Sharma Traders ko 500 nahi diye",
    "Sharma Traders ko 500 nahi 400 diye the",
    "Sharma Traders ge 500 kottilla",
    // Goods, orders, and money coming the other way
    "Sharma Traders ne 20 kg chawal diya",
    "Sharma Traders ne 500 wapas diye",
    "Sharma Traders ko 5 kg rava diya",
    "Sharma Traders ko 1500 ka order diya",
    "Sharma Traders gave me 20 kg rice",
    "Sharma Traders avru 500 kottru",
  ])("no: %s", (text) => expect(saysMoneyGiven(text)).toBe(false));
});

const suppliers = [{ id: "sup_1", name: "SHARMA TRADERS", aliases: [], account: "UPI su•••@upi", verified: true }];
const customers = [{ name: "Ramesh", aliases: [] }];

const result = (toolName: string, value: object): ModelMessage[] => [
  { role: "assistant", content: [{ type: "tool-call", toolCallId: "c1", toolName, input: {} }] },
  { role: "tool", content: [{ type: "tool-result", toolCallId: "c1", toolName, output: { type: "json", value: value as never } }] },
];

describe("alreadyPaidSupplier", () => {
  const check = (text: string, before: ModelMessage[] = []) => alreadyPaidSupplier([...before, { role: "user", content: text }], findMentions(text, customers, [], suppliers), suppliers);

  it("needs a supplier: named, shortened, called a wholesaler, or just asked about", () => {
    expect(check("Sharma Traders ko 500 cash diye")).toBe(true);
    expect(check("Sharma ko 500 diye")).toBe(true);
    expect(check("wholesaler ko 500 cash diye")).toBe(true);
    expect(check("Ramesh ko 500 diye")).toBe(false);
    expect(check("Dukaan ka kiraya 5000 diya")).toBe(false);
    const asked: ModelMessage[] = [{ role: "user", content: "Sharma Traders ko 500 bhejna hai" }, ...result("supplierDues", { status: "dues" }), { role: "assistant", content: "₹500 bhejun?" }];
    expect(check("nahi, cash de diya", asked)).toBe(true);
    expect(check("nahi, cash de diya")).toBe(false);
    for (const text of ["maine unko 500 cash de diye", "pehle hi de diya", "de diya", "no, already paid in cash", "नहीं, कैश दे दिया", "ಇಲ್ಲ, ಕ್ಯಾಶ್ ಕೊಟ್ಟೆ", "illa, cash kotte"]) expect(check(text, asked), text).toBe(true);
    for (const text of ["nahi diya", "de do", "haan", "diya kya?", "haan bhej do"]) expect(check(text, asked), text).toBe(false);
    // Something or somebody else named after that question isn't the supplier.
    for (const text of ["Dukaan ka kiraya 5000 diya", "bijli ka 800 diya", "Raju ko 500 cash diye", "Sharma Traders ko tempo ka 200 diya"]) expect(check(text, asked), text).toBe(false);
  });

  it("takes a bare amount as the answer to how much was given", () => {
    // Real Sarvam looked up the dues instead, and said the supplier owed the shop.
    const chat = (told: string, question: string, answer: string): ModelMessage[] => [{ role: "user", content: told }, { role: "assistant", content: question }, { role: "user", content: answer }];
    const at = (messages: ModelMessage[]) => savesAtOnce(messages, [], suppliers);
    for (const answer of ["500", "₹500", "500 rupaye", "500 cash"]) expect(at(chat("Sharma Traders ko cash de diya", "Kitna cash diya?", answer)), answer).toBe(true);
    expect(at(chat("Sharma Traders ko cash de diya", "Theek hai.", "500"))).toBe(false); // nothing was asked
    expect(at(chat("Sharma Traders ko payment kar do", "Kitna bhejun?", "500"))).toBe(false); // a request to pay
    expect(at(chat("Sharma Traders ko cash de diya", "Kitna cash diya?", "5 kg"))).toBe(false);
    expect(at(chat("Sharma Traders ko cash de diya", "Kitna cash diya?", "500 bhej do"))).toBe(false);
  });

  it("passes on the amount Munshi had just asked about", () => {
    // Real Sarvam once answered "nahi, cash de diya" with "kitna cash diya tha?", having just asked about ₹500.
    const after = (question: string, answer: string) => alreadyPaidNote([{ role: "user", content: "x" }, { role: "assistant", content: question }, { role: "user", content: answer }]);
    expect(after("Unka total ₹26,528.80 baaki hai. Sharma Traders ko ₹500 bhejun?", "nahi, cash de diya")).toContain("₹500:");
    expect(after("Unka total ₹26,528.80 baaki hai, Sharma Traders ko ₹500 bhejun?", "nahi, cash de diya")).toContain("₹500:");
    expect(after("Sharma Traders ko ₹500 bhejun?", "nahi, 300 cash de diya")).toBe(ALREADY_PAID_NOTE);
    expect(after("Sharma Traders ko ₹500 bhejun?", "Gupta ko cash de diya")).toBe(ALREADY_PAID_NOTE);
    expect(after("Kitna cash diya?", "de diya")).toBe(ALREADY_PAID_NOTE);
  });

  it("takes 'payment kar diya' after Munshi's own payment page to be about that page", () => {
    const page: ModelMessage[] = [{ role: "user", content: "haan" }, ...result("paySupplier", { status: "pay_link" }), { role: "assistant", content: "Yahan pay kijiye" }];
    for (const text of ["payment kar diya", "de diya", "paid", "1462 bhej diye"]) expect(check(text, page), text).toBe(false);
    expect(check("nahi, cash de diya", page)).toBe(true);
  });

  it("knows when the message has all it takes to save, so the tool can be required", () => {
    const at = (text: string, before: ModelMessage[] = []) => savesAtOnce([...before, { role: "user", content: text }], findMentions(text, customers, [], suppliers), suppliers);
    for (const text of ["Sharma Traders ko 500 cash diye", "Sharma ko 500 diye", "wholesaler ko 2000 de diye", "शर्मा ट्रेडर्स को 500 दे दिए", "ಶರ್ಮಾ ಟ್ರೇಡರ್ಸ್‌ಗೆ 500 ಕ್ಯಾಶ್ ಕೊಟ್ಟೆ", "Sharma Traders ko 500 cash diye, ab kitna baaki hai?"]) expect(at(text), text).toBe(true);
    // No amount, nobody named, an answer to a question, a request, or a customer: the model decides.
    const asked: ModelMessage[] = [{ role: "user", content: "Sharma Traders ko 500 cash diye" }, ...result("recordSupplierPayment", { status: "possible_repeat" }), { role: "assistant", content: "Naya hai?" }];
    expect(at("haan, 500 naya hai", asked)).toBe(false);
    for (const text of ["Sharma Traders ko cash de diya", "Sharma Traders ko 500 diye aur Gupta ko 300 diye", "ಶರ್ಮಾ ಟ್ರೇಡರ್ಸ್‌ಗೆ 500 ಕೊಡಿ", "शर्मा ट्रेडर्स को 500 भेज दो", "nahi, cash de diya", "Sharma Traders ko 500 bhej do", "Ramesh ko 500 diye", "500 nahi 400 diye the"]) expect(at(text), text).toBe(false);
  });

  it("leaves a message that also names a customer to the model", () => {
    expect(check("Ramesh ne 200 diye aur Sharma Traders ko 500 cash diye")).toBe(false);
  });

  it("stays on through the owner's answer to 'is this a new one?'", () => {
    const asked = (status: string): ModelMessage[] => [{ role: "user", content: "Sharma Traders ko 500 cash diye" }, ...result("recordSupplierPayment", { status }), { role: "assistant", content: "Naya hai?" }];
    expect(check("haan naya hai", asked("possible_repeat"))).toBe(true);
    expect(check("haan", asked("recorded"))).toBe(false);
    expect(check("ab 1000 bhej do", asked("possible_repeat"))).toBe(false);
  });
});

describe("the agent, told of cash already given", () => {
  const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } };
  const call = (toolName: string, input: object): LanguageModelV4GenerateResult => ({ content: [{ type: "tool-call", toolCallId: `call_${toolName}`, toolName, input: JSON.stringify(input) }], finishReason: { unified: "tool-calls", raw: undefined }, usage, warnings: [] });
  const say = (text: string): LanguageModelV4GenerateResult => ({ content: [{ type: "text", text }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] });

  async function run(text: string, ...steps: LanguageModelV4GenerateResult[]) {
    const store = new MemoryStore();
    store.suppliers = suppliers.map((s) => ({ ...s }));
    const seen: LanguageModelV4CallOptions[] = [];
    const model = new MockLanguageModelV4({ doGenerate: async (options) => (seen.push(options), steps[Math.min(seen.length, steps.length) - 1]!) });
    const routes: string[] = [];
    const agent = createKhataAgent({ model, store, shopName: "T", language: "hi", approvalSecret: "test-secret", onRoute: (r) => routes.push(`${r.desk} ${r.by}`) });
    const reply = await agent.generate({ messages: [{ role: "user", content: text }] });
    const tools = seen.map((o) => (o.tools ?? []).map((t) => t.name));
    return { store, reply, tools, choices: seen.map((o) => o.toolChoice?.type), routes, notes: seen.map((o) => JSON.stringify(o.prompt.filter((m) => m.role === "system"))) };
  }

  it("has nothing to pay with, and is told to save it", async () => {
    const { store, tools, choices, routes, notes } = await run("Sharma ko 500 cash diye", call("recordSupplierPayment", { supplierName: "Sharma", amount: 500 }), say("₹500 likh diya."));
    expect(routes).toEqual(["stock supplier"]);
    // Real Sarvam once said "record kar diya gaya hai" here without calling anything.
    expect(tools[0]).toEqual(["recordSupplierPayment"]);
    expect(choices).toEqual(["required", "auto"]);
    expect(tools[1]).toEqual(["recordSupplierPayment"]); // saved, and the message says nothing else: only the reply is left
    expect(notes[0]).toContain(ALREADY_PAID_NOTE);
    expect(notes[1]).not.toContain(ALREADY_PAID_NOTE); // saved: nothing more to do
    expect(store.entries).toMatchObject([{ kind: "supplier_payment", amountPaise: 50000 }]);
    expect(store.payouts).toEqual([]);
  });

  it("isn't made to save it again when the app asks again after an empty reply", async () => {
    const text = "Sharma ko 500 cash diye";
    const { store, reply } = await run(text, call("recordSupplierPayment", { supplierName: "Sharma", amount: 500 }), say(""));
    expect(reply.text).toBe("");
    const offered: string[][] = [];
    const choices: (string | undefined)[] = [];
    const model = new MockLanguageModelV4({
      doGenerate: async (options) => (offered.push((options.tools ?? []).map((t) => t.name)), choices.push(options.toolChoice?.type), say("₹500 likh diya.")),
    });
    const again = await createKhataAgent({ model, store, shopName: "T", language: "hi", approvalSecret: "test-secret", specialists: false }).generate({ messages: [{ role: "user", content: text }, ...reply.responseMessages] });
    expect(offered).toEqual([["recordSupplierPayment"]]);
    expect(choices).toEqual(["auto"]);
    expect(again.text).toBe("₹500 likh diya.");
    expect(store.entries).toHaveLength(1);
  });

  it("asks how much when no amount was said", async () => {
    const { store, tools, choices } = await run("Sharma Traders ko cash de diya", say("Kitna diya?"));
    // With every tool, real Sarvam went back to "Rava 25 kg bik gaya" from earlier and did it again.
    expect([...tools[0]!].sort()).toEqual(["correctEntry", "recordSupplierPayment"]);
    expect(choices).toEqual(["auto"]);
    expect(store.entries).toEqual([]);
  });

  it("can still act on the rest of the message once the payment is saved", async () => {
    const { tools, choices } = await run("Sharma ko 500 cash diye aur 5 kg chawal bika", call("recordSupplierPayment", { supplierName: "Sharma", amount: 500 }), say("Likh diya."));
    expect(tools[0]).toEqual(["recordSupplierPayment"]);
    expect(choices[0]).toBe("required");
    expect(tools[1]).toEqual(expect.arrayContaining(["updateStock", "recordSale"]));
    for (const name of ["paySupplier", "supplierDues", "handOff"]) expect(tools[1]).not.toContain(name);
  });

  it("still has them for a request to pay", async () => {
    const { tools } = await run("Sharma Traders ko 500 bhej do", say("₹500 bhejun?"));
    expect(tools[0]).toEqual(expect.arrayContaining(["supplierDues", "paySupplier"]));
  });
});

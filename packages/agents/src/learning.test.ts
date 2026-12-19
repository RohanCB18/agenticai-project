import type { LanguageModelV4GenerateResult } from "@ai-sdk/provider";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { keepable, type KnownFact, learnFromExchange, memoryPrompt, parseMemoryOps, worthLearning } from "./learning";

const known: KnownFact[] = [
  { id: "uuid-1", fact: "Ramesh is the husband of Lakshmi, the owner's neighbour.", about: "Ramesh" },
  { id: "uuid-2", fact: "The owner likes to be called Akka.", about: null },
];
const customers = ["Ramesh", "Fatima", "Anand"];

describe("what may be remembered", () => {
  it("lasting facts about people and preferences", () => {
    expect(keepable("Fatima prefers reminders on WhatsApp, not calls.")).toBe(true);
    expect(keepable("The shop is closed on Sundays.")).toBe(true);
  });

  it("never amounts, balances or numbers the ledger and customer record own", () => {
    expect(keepable("Ramesh owes ₹500.")).toBe(false);
    expect(keepable("Ramesh has 500 rupaye udhaar.")).toBe(false);
    expect(keepable("Fatima's balance is cleared.")).toBe(false);
    expect(keepable("Anand's number is 9800000003.")).toBe(false);
    expect(keepable("ok")).toBe(false);
  });

  it("not facts that say nothing, nor Munshi's own name as the owner's", () => {
    expect(keepable("Suresh is a customer of the shop.")).toBe(false);
    expect(keepable("The shop owner prefers to be called Munshi and wants the assistant to talk in Kannada only.")).toBe(false);
    expect(keepable("Suresh is a customer who comes on Sundays.")).toBe(true);
    expect(keepable("The owner likes to be called Didi.")).toBe(true);
    expect(keepable("The owner wants Munshi to call customers politely.")).toBe(true);
  });

  it("only from messages that could hold a fact", () => {
    expect(worthLearning("haan")).toBe(false);
    expect(worthLearning("ok ji")).toBe(false);
    expect(worthLearning("Ramesh Lakshmi ke pati hain")).toBe(true);
  });
});

describe("the model's answer", () => {
  it("shows known facts under short ids, never uuids", () => {
    const prompt = memoryPrompt({ owner: "Ramesh ab Mysore shift ho gaye", reply: "Theek hai" }, known, customers);
    expect(prompt).toContain("f1: Ramesh is the husband of Lakshmi, the owner's neighbour. (about Ramesh)");
    expect(prompt).not.toContain("uuid-1");
  });

  it("becomes safe operations: real ids, keepable facts, known customers", () => {
    const answer = `\`\`\`json
{"memory": [
  {"op": "add", "fact": "Fatima prefers reminders on WhatsApp.", "about": "fatima"},
  {"op": "update", "id": "f2", "fact": "The owner likes to be called Didi.", "about": null},
  {"op": "delete", "id": "f1"},
  {"op": "delete", "id": "f9"},
  {"op": "add", "fact": "Anand owes ₹95.", "about": "Anand"},
  {"op": "add", "fact": "Suresh is a new supplier.", "about": "Suresh"},
  {"op": "add", "fact": "The owner likes to be called Akka.", "about": null}
]}
\`\`\``;
    expect(parseMemoryOps(answer, known, customers)).toEqual([
      { op: "add", fact: "Fatima prefers reminders on WhatsApp.", about: "Fatima" },
      { op: "update", id: "uuid-2", fact: "The owner likes to be called Didi.", about: null },
      { op: "delete", id: "uuid-1" },
      // f9 was never shown; the ₹95 is the ledger's; Suresh isn't a customer, so the fact is the shop's.
      { op: "add", fact: "Suresh is a new supplier.", about: null },
      // "Akka" is already known: not added twice.
    ]);
  });

  it("is ignored when it isn't JSON", () => {
    expect(parseMemoryOps("Nothing to remember here.", known, customers)).toEqual([]);
    expect(parseMemoryOps('{"memory": "none"}', known, customers)).toEqual([]);
  });
});

describe("learning from an exchange", () => {
  const replying = (text: string) =>
    new MockLanguageModelV4({
      doGenerate: async (): Promise<LanguageModelV4GenerateResult> => ({
        content: [{ type: "text", text }],
        finishReason: { unified: "stop", raw: "stop" },
        usage: { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 10, text: 10, reasoning: 0 } },
        warnings: [],
      }),
    });

  it("asks the model, quickly, and applies only what's safe", async () => {
    const model = replying('{"memory": [{"op": "add", "fact": "Fatima comes in on Saturday mornings.", "about": "Fatima"}]}');
    const ops = await learnFromExchange(model, { owner: "Fatima har Saturday subah aati hai", reply: "Theek hai" }, known, customers);
    expect(ops).toEqual([{ op: "add", fact: "Fatima comes in on Saturday mornings.", about: "Fatima" }]);
    const call = model.doGenerateCalls[0]!;
    expect(call.temperature).toBe(0);
    expect(call.providerOptions).toEqual({ sarvam: { reasoningEffort: "none" } });
  });

  it("adds nothing about a customer the owner didn't name", async () => {
    // Live, 19 Dec: a question about Ramesh re-saved a fact about Fatima.
    const model = replying('{"memory": [{"op": "add", "fact": "Fatima comes to the shop every Saturday morning.", "about": "Fatima"}, {"op": "add", "fact": "Fatima visits on Saturdays.", "about": null}]}');
    expect(await learnFromExchange(model, { owner: "Ramesh kab pay karta hai?", reply: "Saturday ko" }, known, customers)).toEqual([]);
    const shop = replying('{"memory": [{"op": "add", "fact": "The shop is closed on Sundays.", "about": null}]}');
    expect(await learnFromExchange(shop, { owner: "Sunday ko dukaan band rehti hai", reply: "Theek hai" }, known, customers)).toHaveLength(1);
    // A name in the owner's own script, matched by the app with its aliases.
    expect(await learnFromExchange(model, { owner: "ಫಾತಿಮಾ ಪ್ರತಿ ಶನಿವಾರ ಬರುತ್ತಾರೆ", reply: "ಸರಿ" }, known, customers, ["Fatima"])).toHaveLength(2);
  });

  it("doesn't ask about a plain yes, and survives a model that fails", async () => {
    const model = replying("{}");
    expect(await learnFromExchange(model, { owner: "haan", reply: "Done" }, known, customers)).toEqual([]);
    expect(model.doGenerateCalls).toHaveLength(0);
    const broken = new MockLanguageModelV4({
      doGenerate: async () => {
        throw new Error("Rate limit exceeded");
      },
    });
    const quiet = console.warn;
    console.warn = () => {};
    expect(await learnFromExchange(broken, { owner: "Fatima har Saturday aati hai", reply: "ok" }, known, customers)).toEqual([]);
    console.warn = quiet;
  });
});

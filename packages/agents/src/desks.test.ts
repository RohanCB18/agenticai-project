import type { LanguageModelV4CallOptions } from "@ai-sdk/provider";
import type { ModelMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { deskInstructions, deskTools, endsWithQuestion, handedOffTo, routeMessage } from "./desks";

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

/** A router model that answers `desk` and remembers what it was asked. */
function router(desk: string) {
  const prompts: LanguageModelV4CallOptions["prompt"][] = [];
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      prompts.push(options.prompt);
      return { content: [{ type: "text", text: desk }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] };
    },
  });
  return { model, prompts };
}

const promptText = (prompt: LanguageModelV4CallOptions["prompt"]) => JSON.stringify(prompt.filter((m) => m.role === "user"));

describe("routeMessage", () => {
  it("skips the model for approvals and QR requests", async () => {
    const { model, prompts } = router("stock");
    const approval: ModelMessage[] = [{ role: "tool", content: [{ type: "tool-approval-response", approvalId: "a1", approved: true }] }];
    expect(await routeMessage(model, approval, false)).toMatchObject({ desk: "general", by: "approval" });
    expect(await routeMessage(model, [{ role: "user", content: "Fatima ka QR dikhao" }], true)).toMatchObject({ desk: "collections", by: "qr" });
    expect(prompts).toHaveLength(0);
  });

  it("sends a message about a supplier to the stock desk without asking the model", async () => {
    // Live, "sharma traders ko abhi total kitna dena hai" went to collections, which has customers only.
    const { model, prompts } = router("collections");
    const asked: ModelMessage[] = [{ role: "user", content: "sharma traders ko abhi total kitna dena hai" }];
    expect(await routeMessage(model, asked, false, null, true)).toMatchObject({ desk: "stock", by: "supplier" });
    expect(prompts).toHaveLength(0);
  });

  it("shows Munshi's last words only when the owner just answers them", async () => {
    const { model, prompts } = router("collections");
    const asked: ModelMessage[] = [
      { role: "user", content: "Ramesh ka kitna baaki hai?" },
      { role: "assistant", content: "Ramesh ka 450 baaki hai. Link bhejun?" },
    ];
    await routeMessage(model, [...asked, { role: "user", content: "haan bhejo" }], false);
    await routeMessage(model, [...asked, { role: "user", content: "Chawal kitna bacha hai abhi?" }], false);
    expect(promptText(prompts[0]!)).toContain("Link bhejun?");
    expect(promptText(prompts[1]!)).not.toContain("Link bhejun?");
  });

  it("counts a reply as a question when it ends by asking, even with a short note after", () => {
    expect(endsWithQuestion("Link bhejun?")).toBe(true);
    expect(endsWithQuestion("Unko ₹100 bhejun? UPI su•••@upi pe jayega.")).toBe(true);
    expect(endsWithQuestion("Kya likhun? Theek hai, Ramesh ka 450 udhaar likh diya, aur Fatima ka 200 bhi khata mein jod diya hai.")).toBe(false);
    expect(endsWithQuestion("Ramesh ka balance 0 rupaye hai.")).toBe(false);
  });

  it("sends a short answer back to the desk whose tool asked the question", async () => {
    // Live: "poora 3,900 payment karun?" came from the stock desk (supplierDues), and each "haan"
    // was routed to the collections desk, which can't pay a supplier.
    const { model, prompts } = router("collections");
    const asked: ModelMessage[] = [
      { role: "user", content: "Sharma Traders ko 100 rupaye payment kar do" },
      { role: "assistant", content: [{ type: "tool-call", toolCallId: "c1", toolName: "supplierDues", input: { supplierName: "Sharma Traders" } }] },
      { role: "tool", content: [{ type: "tool-result", toolCallId: "c1", toolName: "supplierDues", output: { type: "json", value: { status: "dues" } } }] },
      { role: "assistant", content: "Sharma Traders par 3,900 baaki hain, UPI su•••@upi pe jayega. Poora 3,900 payment karun?" },
    ];
    for (const answer of ["haan", "HAA", "Haan, pay karo."]) {
      expect(await routeMessage(model, [...asked, { role: "user", content: answer }], false)).toMatchObject({ desk: "stock", by: "answer" });
    }
    // A short note after the question still makes it a question. Live, "Haan, pay karo." after
    // "Unko ₹100 bhejun? UPI su•••@upi pe jayega." was recorded as a customer's payment.
    const noteAfter: ModelMessage[] = [...asked.slice(0, 3), { role: "assistant", content: "Poora baaki ₹3,900 hai. Unko ₹100 bhejun? UPI su•••@upi pe jayega." }];
    expect(await routeMessage(model, [...noteAfter, { role: "user", content: "Haan, pay karo." }], false)).toMatchObject({ desk: "stock", by: "answer" });
    // With no tool behind the question, the model still decides.
    await routeMessage(model, [{ role: "user", content: "Hi" }, { role: "assistant", content: "Kya madad karun?" }, { role: "user", content: "haan" }], false);
    expect(prompts).toHaveLength(1);
  });

  it("keeps a restock, its order and its payment at the stock desk", async () => {
    // Live, 23 Dec: after an order was placed, "₹17,472 pay karein?" "haan" went to the khata desk.
    const { model, prompts } = router("khata");
    const step = (toolName: string, value: object): ModelMessage[] => [
      { role: "assistant", content: [{ type: "tool-call", toolCallId: "c1", toolName, input: {} }] },
      { role: "tool", content: [{ type: "tool-result", toolCallId: "c1", toolName, output: { type: "json", value: value as never } }] },
    ];
    const placed: ModelMessage[] = [{ role: "user", content: "haan" }, ...step("placeSupplierOrder", { status: "ordered" }), { role: "assistant", content: "Order ho gaya. Ab Sharma Traders ko ₹17,472 pay karein?" }];
    expect(await routeMessage(model, [...placed, { role: "user", content: "haan" }], false)).toMatchObject({ desk: "stock", by: "answer" });
    const refused: ModelMessage[] = [{ role: "user", content: "500 kg chawal 30000 mein becha" }, ...step("updateStock", { status: "not_enough_stock" }), { role: "assistant", content: "Utna nahi hai. Order karun?" }];
    expect(await routeMessage(model, [...refused, { role: "user", content: "haan" }], false)).toMatchObject({ desk: "stock", by: "answer" });
    expect(prompts).toHaveLength(0);
  });

  it("ignores Munshi's last words when it didn't ask anything", async () => {
    // Live: after this balance reply, "Akki eshtu ide" went to the khata desk.
    const { model, prompts } = router("stock");
    await routeMessage(
      model,
      [
        { role: "user", content: "Ramesh ne 200 diye, ab kitna baaki hai?" },
        { role: "assistant", content: "Ramesh ka balance 0 rupaye hai." },
        { role: "user", content: "Akki eshtu ide" },
      ],
      false,
      '"akki" is the product Rice',
    );
    expect(promptText(prompts[0]!)).not.toContain("balance");
    expect(promptText(prompts[0]!)).toContain("akki");
    expect(promptText(prompts[0]!)).toContain("the product Rice");
  });

  it("falls back to general when the model fails", async () => {
    const model = new MockLanguageModelV4({
      doGenerate: async () => {
        throw new Error("429 rate limit");
      },
    });
    expect(await routeMessage(model, [{ role: "user", content: "Namaste" }], false)).toMatchObject({ desk: "general", by: "fallback" });
  });
});

describe("desks", () => {
  it("give each specialist only its own rules", () => {
    const khata = deskInstructions("khata", "Test", "hi");
    expect(khata).toContain("khata desk");
    expect(khata).toContain("recordCredit");
    expect(khata).not.toContain("sendPaymentLink");
    const general = deskInstructions("general", "Test", "hi");
    for (const tool of ["recordCredit", "sendPaymentLink", "showPaymentQr", "updateStock", "remember"]) expect(general).toContain(tool);
    expect(general).not.toContain("handOff");
  });

  it("tag products with lookupGst and setProductGst at any desk that can, never through the portal", () => {
    // Live, "Rice ka HSN laga do" went to the general desk, whose rules sent HSN questions to the portal.
    for (const desk of ["general", "stock"] as const) {
      const rules = deskInstructions(desk, "Test", "hi");
      expect(rules).toContain("then call setProductGst");
      expect(rules).toContain("Never use the portal to tag a product");
      expect(rules).not.toContain("or the owner asks for an item's HSN code, call checkGstPortal");
    }
    expect(deskTools("general", true)).toContain("setProductGst");
  });

  it("offer a hand-off only before one has happened", () => {
    expect(deskTools("stock", true)).toContain("handOff");
    expect(deskTools("stock", false)).not.toContain("handOff");
    expect(deskTools("general", true)).not.toContain("handOff");
  });

  it("only count a hand-off from the current turn", () => {
    const handOff = (desk: string): ModelMessage => ({
      role: "tool",
      content: [{ type: "tool-result", toolCallId: "h1", toolName: "handOff", output: { type: "json", value: { status: "handed_off", desk } } }],
    });
    expect(handedOffTo([{ role: "user", content: "Ramesh ne 200 diye" }, handOff("khata")])).toBe("khata");
    expect(handedOffTo([handOff("khata"), { role: "user", content: "Chawal kitna hai?" }])).toBeNull();
  });
});

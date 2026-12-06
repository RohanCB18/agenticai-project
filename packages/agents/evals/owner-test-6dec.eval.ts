import type { ModelMessage } from "ai";
import { expect, it } from "vitest";
import { createKhataAgent } from "../src/khata-agent";
import { sarvamModel } from "../src/models";
import { MemoryStore } from "../src/testing/memory-store";
import { pendingApprovals } from "../src/threads";
import { detectLanguage } from "../src/voice";

// Three slips from the owner's own Telegram test on 6 Dec 2026, with real Sarvam:
// - "Suresh ko payment link bhejo" showed a ₹200 approval button, and only after the tap said
//   Suresh had no phone number saved.
// - "Ramesh kab pay karta hai?" (with a history question) got "no information": the khata desk had
//   no paymentHabits tool.
// - After "from now on, talk in Kannada only", a Hinglish message got a Hinglish reply with one
//   Kannada word ("naale") in it.
//   npm run eval -w @munshi/agents -- owner-test-6dec     (needs SARVAM_API_KEY)

const key = process.env.SARVAM_API_KEY;

function shop() {
  return new MemoryStore();
}

const agentFor = (store: MemoryStore) =>
  createKhataAgent({
    model: sarvamModel(key!),
    store,
    shopName: "RCB general stores",
    language: "hi",
    channel: "telegram",
    approvalSecret: "eval-only-secret",
    detectLanguage: (text) => detectLanguage({ apiKey: key!, text }),
  });

const toolsCalled = (messages: ModelMessage[]) =>
  messages.flatMap((m) => (m.role === "assistant" && Array.isArray(m.content) ? m.content.filter((p) => p.type === "tool-call").map((p) => p.toolName) : []));

it.skipIf(!key)("asks for the missing number before any approval button", { timeout: 180_000 }, async () => {
  const store = shop();
  const suresh = await store.addCustomer({ name: "Suresh" });
  await store.addLedgerEntry({ kind: "credit_given", amountPaise: 20000, customerId: suresh.id });
  const messages: ModelMessage[] = [{ role: "user", content: "Suresh ko payment link bhejo" }];
  const out = await agentFor(store).generate({ messages });
  console.log(`  reply: ${out.text.trim()}`);
  expect(pendingApprovals([...messages, ...out.responseMessages])).toHaveLength(0);
  expect(store.links).toHaveLength(0);
  expect(out.text).toMatch(/number|नंबर|ನಂಬರ್|mobile/i);
});

it.skipIf(!key)("answers how a customer pays, even next to a history question", { timeout: 180_000 }, async () => {
  const store = shop();
  const ramesh = await store.addCustomer({ name: "Ramesh", phone: "9999999999" });
  await store.addLedgerEntry({ kind: "credit_given", amountPaise: 45000, customerId: ramesh.id });
  await store.addLedgerEntry({ kind: "payment_received", amountPaise: 30000, customerId: ramesh.id });
  const messages: ModelMessage[] = [{ role: "user", content: "Ramesh ne pichhle mahine kya liya? Ramesh kab pay karta hai? dono answer karo" }];
  const out = await agentFor(store).generate({ messages });
  const tools = toolsCalled(out.responseMessages);
  console.log(`  tools: ${tools.join(", ")}\n  reply: ${out.text.trim()}`);
  expect(tools).toContain("paymentHabits");
});

it.skipIf(!key)("keeps to the language the owner chose, whatever they write in", { timeout: 180_000 }, async () => {
  const store = shop();
  const suresh = await store.addCustomer({ name: "Suresh", phone: "9999999998" });
  await store.addLedgerEntry({ kind: "credit_given", amountPaise: 20000, customerId: suresh.id });
  await store.remember({ fact: "From now on, talk in Kannada only." });
  for (const text of ["Suresh ka kitna baaki hai?", "how much does Suresh owe?"]) {
    const out = await agentFor(store).generate({ messages: [{ role: "user", content: text }] });
    const reply = out.text.trim();
    const lang = await detectLanguage({ apiKey: key!, text: reply });
    console.log(`> ${text}\n  reply (${lang?.languageCode}/${lang?.scriptCode}): ${reply}`);
    expect(lang?.languageCode).toBe("kn-IN");
    expect(reply).not.toMatch(/[ऀ-ॿ]/); // no Devanagari
  }
});

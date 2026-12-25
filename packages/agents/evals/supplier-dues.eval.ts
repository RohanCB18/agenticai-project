import type { ModelMessage } from "ai";
import { expect, it } from "vitest";
import { createKhataAgent } from "../src/khata-agent";
import { sarvamModel } from "../src/models";
import { pendingApprovals } from "../src/threads";
import { detectLanguage } from "../src/voice";
import { BEFORE, DUES_CASES, duesShop } from "./supplier-dues-cases";

// "sharma traders ko abhi total kitna dena hai", with real Sarvam. Live on 23 Dec 2026 it was
// answered with what customers owe the shop ("Rohan ka ₹390 baaki hai"). The two last questions are
// about customers and must stay so.
//   npm run eval -w @munshi/agents -- supplier-dues     (needs SARVAM_API_KEY)

const key = process.env.SARVAM_API_KEY;

for (const c of DUES_CASES) {
  it.skipIf(!key)(c.ask, { timeout: 180_000 }, async () => {
    const store = await duesShop();
    const agent = () =>
      createKhataAgent({ model: sarvamModel(key!), store, shopName: "RCB general stores", language: "hi", channel: "telegram", approvalSecret: "eval-only-secret", detectLanguage: (text) => detectLanguage({ apiKey: key!, text }) });
    let messages: ModelMessage[] = [...BEFORE, { role: "user", content: c.ask }];
    const first = await agent().generate({ messages });
    console.log(`> ${c.ask}\n  ${first.text.trim()}`);
    expect(first.steps.flatMap((s) => s.toolCalls.map((t) => t.toolName))).toContain(c.tool);
    expect(first.text).toMatch(c.says);
    if (c.not) expect(first.text).not.toMatch(c.not);
    if (!c.then) return;
    messages = [...messages, ...first.responseMessages, { role: "user", content: c.then.answer }];
    const second = await agent().generate({ messages });
    expect(pendingApprovals([...messages, ...second.responseMessages])[0]).toMatchObject({ toolName: "paySupplier", input: { amount: c.then.pays } });
  });
}

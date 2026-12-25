import { expect, it } from "vitest";
import { resolveModel } from "../src/models";
import { lowProducts, restockAdviceText } from "../src/restock";
import { runRestockAgent } from "../src/restock-agent";
import { NOW, type Ordered, SCENARIOS, ScenarioWholesaler } from "./restock-scenarios";

// The restock agent with real Sarvam, on shops where the sensible order is known. The fixed rule
// gets 4 of these 12 right (it can't see what is on its way, how fast things sell, or what the
// owner said).
//   npm run eval -w @munshi/agents -- restock-agent     (needs SARVAM_API_KEY)

const key = process.env.SARVAM_API_KEY;

for (const scenario of SCENARIOS) {
  it.skipIf(!key)(scenario.name, { timeout: 150_000 }, async () => {
    const store = scenario.store();
    const low = lowProducts(store.products);
    const advice = await runRestockAgent({ model: resolveModel({ sarvamApiKey: key }), store, supplier: new ScenarioWholesaler(), shopName: "RCB general stores", low, now: NOW });
    expect(advice, "no plan passed the checks").not.toBeNull();
    const ordered: Ordered = Object.fromEntries((advice!.quote?.lines ?? []).map((l) => [l.requested ?? l.item, l.quantity]));
    console.log(`${restockAdviceText(low, advice!, null)}\n  ${advice!.rounds} rounds, ${advice!.sentBack} sent back: ${advice!.trail.join(" > ")}`);
    expect(scenario.wrong(ordered)).toBeNull();
  });
}

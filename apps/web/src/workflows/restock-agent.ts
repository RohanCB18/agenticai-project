import type { RestockAdvice } from "@munshi/agents";

// The restock agent as a durable workflow: it looks around, gets quotes and decides over several
// model calls, longer than a chat turn or a sale can wait. Two steps, so a retry of the message
// never makes the agent think again. Steps import app code dynamically, as in the other workflows.

export type RestockAgentInput = { merchantId: string; holdId: string };

export async function restockAgent({ merchantId, holdId }: RestockAgentInput): Promise<{ by: "agent" | "rule"; outcome: "none" | "asked" | "told" }> {
  "use workflow";
  const advice = await think(merchantId, holdId);
  return { by: advice ? "agent" : "rule", outcome: await tell(merchantId, holdId, advice) };
}

async function think(merchantId: string, holdId: string): Promise<RestockAdvice | null> {
  "use step";
  const [{ createAdminClient }, { thinkAboutRestock }] = await Promise.all([import("@/lib/supabase/admin"), import("@/lib/restock")]);
  return thinkAboutRestock(createAdminClient(), merchantId, holdId);
}

async function tell(merchantId: string, holdId: string, advice: RestockAdvice | null) {
  "use step";
  const [{ createAdminClient }, { finishRestock }] = await Promise.all([import("@/lib/supabase/admin"), import("@/lib/restock")]);
  return finishRestock(createAdminClient(), merchantId, holdId, advice);
}

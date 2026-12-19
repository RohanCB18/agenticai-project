import "server-only";
import { findMentions, isLanguageChoiceFact, type KnownFact, learnFromExchange, type MemoryOp, sarvamModel } from "@munshi/agents";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { LanguageModel } from "ai";
import { type Embed, configuredEmbedder } from "@/lib/knowledge";

// Munshi's learning memory, in the shop's own Supabase (Mem0-style, without sending anything to a
// memory service): after each exchange, learnFromTurn asks Sarvam what lasting facts it holds and
// adds, updates or drops them (packages/agents/src/learning.ts decides what is safe to keep);
// before each reply, recallNote finds the facts that matter to the message, by meaning (gte-small
// embeddings, match_memories) and by the customers it names, and the agent reads them as a note.

type Row = { id: string; fact: string; customer_id: string | null; origin: string; similarity: number };
type Customer = { id: string; name: string; aliases: string[] | null };

/** The owner's own preferences ("call me Akka") apply whatever the message is about. */
const SHOP_FACTS = 8;
/** Facts recalled by meaning or by the customers named. */
const RELATED = 8;
/**
 * Similarity to count as the same fact, so a fact said twice is kept once. Only near-identical
 * wording about the same customer: gte-small puts opposites close together ("WhatsApp, not a call"
 * and "a call, not WhatsApp" scored over 0.93 live), and the model, which sees the related facts,
 * decides whether a fact is new.
 */
const SAME_FACT = 0.985;

const toVector = (v: number[]) => JSON.stringify(v);

async function customersOf(db: SupabaseClient, merchantId: string): Promise<Customer[]> {
  const { data } = await db.from("customers").select("id, name, aliases").eq("merchant_id", merchantId);
  return (data ?? []) as Customer[];
}

/** The customers a message names, by the shop's own names for them. */
function named(customers: Customer[], names: string[]): Customer[] {
  return customers.filter((c) => names.some((n) => n.trim().toLowerCase() === c.name.trim().toLowerCase()));
}

/** Gives older facts (saved before memory learned, or by the remember tool) their embedding. */
async function embedMissing(db: SupabaseClient, merchantId: string, embed: Embed) {
  const { data } = await db.from("memories").select("id, fact").eq("merchant_id", merchantId).is("embedding", null).limit(20);
  for (const row of (data ?? []) as { id: string; fact: string }[]) {
    try {
      await db.from("memories").update({ embedding: toVector(await embed(row.fact)) }).eq("id", row.id).eq("merchant_id", merchantId);
    } catch {
      return; // the embed service is down: recall falls back to shop facts and named customers
    }
  }
}

async function related(db: SupabaseClient, merchantId: string, vector: number[] | null, customerIds: string[], limit = RELATED, minSimilarity = 0.78): Promise<Row[]> {
  const { data, error } = await db.rpc("match_memories", {
    p_merchant_id: merchantId,
    // Without a vector, only the named customers' facts come back (nothing is that similar).
    p_embedding: toVector(vector ?? [1, ...Array<number>(383).fill(0)]),
    p_customer_ids: customerIds,
    p_limit: limit,
    p_min_similarity: vector ? minSimilarity : 2,
  });
  if (error) throw new Error(`Recall failed: ${error.message}`);
  return (data ?? []) as Row[];
}

/**
 * The note the agent reads before replying: the owner's shop-wide facts, and the facts related to
 * this message. Null when there is nothing to recall. Never throws.
 */
export async function recallNote(db: SupabaseClient, merchantId: string, text: string, customerNames: string[], embed: Embed | undefined = configuredEmbedder()): Promise<string | null> {
  try {
    const customers = await customersOf(db, merchantId);
    const ids = named(customers, customerNames).map((c) => c.id);
    const vector = embed && text.trim() ? await embed(text).catch(() => null) : null;
    const [{ data: shop }, found] = await Promise.all([
      db.from("memories").select("id, fact").eq("merchant_id", merchantId).is("customer_id", null).order("updated_at", { ascending: false }).limit(SHOP_FACTS),
      related(db, merchantId, vector, ids),
    ]);
    const nameOf = new Map(customers.map((c) => [c.id, c.name]));
    const lines = new Map<string, string>();
    for (const m of (shop ?? []) as { id: string; fact: string }[]) lines.set(m.id, `- ${m.fact}`);
    for (const m of found) lines.set(m.id, `- ${m.customer_id ? `(${nameOf.get(m.customer_id) ?? "a customer"}) ` : ""}${m.fact}`);
    if (lines.size === 0) return null;
    return `What you remember from earlier conversations (use it when it helps; never add to it, and never take an amount from it, the khata has those):\n${[...lines.values()].join("\n")}`;
  } catch (error) {
    console.warn("[munshi] memory recall failed:", error instanceof Error ? error.message : error);
    return null;
  }
}

export type Learned = { added: number; updated: number; forgot: number };

/**
 * After an exchange: what Munshi learned from it, applied to the shop's memories. The related
 * facts it already holds are shown to the model, so it updates or drops them rather than piling
 * up duplicates. Never throws.
 */
export async function learnFromTurn(
  db: SupabaseClient,
  merchantId: string,
  turn: { owner: string; reply: string; source: string },
  deps: { model?: LanguageModel; embed?: Embed } = {},
): Promise<Learned> {
  const none = { added: 0, updated: 0, forgot: 0 };
  const apiKey = process.env.SARVAM_API_KEY;
  const model = deps.model ?? (apiKey ? sarvamModel(apiKey) : undefined);
  const embed = deps.embed ?? configuredEmbedder();
  if (!model || !embed) return none;
  try {
    await embedMissing(db, merchantId, embed);
    const customers = await customersOf(db, merchantId);
    const mentioned = named(
      customers,
      findMentions(turn.owner, customers.map((c) => ({ name: c.name, aliases: c.aliases ?? [] })), [], []).flatMap((m) => m.customers),
    );
    const vector = await embed(turn.owner).catch(() => null);
    // The reply-language choice is kept by code (language-choice.ts): the model isn't shown it to rewrite.
    const rows = (await related(db, merchantId, vector, mentioned.map((c) => c.id), 10, 0.72)).filter((r) => !isLanguageChoiceFact(r.fact));
    const nameOf = new Map(customers.map((c) => [c.id, c.name]));
    const known: KnownFact[] = rows.map((r) => ({ id: r.id, fact: r.fact, about: r.customer_id ? (nameOf.get(r.customer_id) ?? null) : null }));
    const ops = await learnFromExchange(model, { owner: turn.owner, reply: turn.reply }, known, customers.map((c) => c.name), mentioned.map((c) => c.name));
    const result = await applyOps(db, merchantId, ops, { customers, embed, evidence: turn.owner, source: turn.source });
    if (result.added + result.updated + result.forgot) console.info(`[munshi] memory: learned ${result.added}, updated ${result.updated}, forgot ${result.forgot}`);
    return result;
  } catch (error) {
    console.warn("[munshi] memory learning failed:", error instanceof Error ? error.message : error);
    return none;
  }
}

async function applyOps(db: SupabaseClient, merchantId: string, ops: MemoryOp[], ctx: { customers: Customer[]; embed: Embed; evidence: string; source: string }): Promise<Learned> {
  const result = { added: 0, updated: 0, forgot: 0 };
  const customerId = (about: string | null) => (about ? (ctx.customers.find((c) => c.name === about)?.id ?? null) : null);
  for (const op of ops) {
    if (op.op === "delete") {
      const { data } = await db.from("memories").delete().eq("id", op.id).eq("merchant_id", merchantId).select("id");
      result.forgot += (data ?? []).length;
      continue;
    }
    const vector = await ctx.embed(op.fact);
    if (op.op === "update") {
      const { data } = await db
        .from("memories")
        .update({ fact: op.fact, customer_id: customerId(op.about), embedding: toVector(vector), evidence: ctx.evidence.slice(0, 300), updated_at: new Date().toISOString() })
        .eq("id", op.id)
        .eq("merchant_id", merchantId)
        .select("id");
      result.updated += (data ?? []).length;
      continue;
    }
    // The same fact about the same customer, worded a little differently, is kept once.
    const twins = await related(db, merchantId, vector, [], 3, SAME_FACT);
    if (twins.some((t) => t.customer_id === customerId(op.about))) continue;
    const { error } = await db.from("memories").insert({
      merchant_id: merchantId,
      customer_id: customerId(op.about),
      fact: op.fact,
      embedding: toVector(vector),
      origin: "learned",
      evidence: ctx.evidence.slice(0, 300),
      source: ctx.source,
    });
    if (!error) result.added++;
  }
  return result;
}

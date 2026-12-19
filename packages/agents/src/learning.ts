import { generateText, type LanguageModel } from "ai";
import { findMentions } from "./mentions";
import { plainYesNo } from "./restock";

// Munshi's memory learns, Mem0-style: after each exchange, a model reads what the owner said
// alongside the related facts Munshi already holds, and decides for each lasting fact whether to
// add it, update one it contradicts, drop one the owner says is no longer true, or do nothing.
// The app stores the facts in its own database with an embedding each (gte-small), and recalls the
// ones that matter to the next message by meaning and by the customers it names.
//
// What the model may write is checked in plain code: a fact that carries an amount, a balance or
// a phone number is refused (the ledger and the customer record own those, and a remembered
// "Ramesh owes ₹500" would go stale the moment he pays), and it can only change facts it was shown.

export type KnownFact = { id: string; fact: string; about: string | null };

export type MemoryOp =
  | { op: "add"; fact: string; about: string | null }
  | { op: "update"; id: string; fact: string; about: string | null }
  | { op: "delete"; id: string };

/** Amounts, balances, prices and numbers long enough to be a phone or an account: the ledger's, not memory's. */
const LEDGER_WORDS = /₹|\brs\.?\s*\d|\brupe(e|es)\b|rupa(ye|ya|y)\b|\d{4,}|\b(udhaar|udhar|owes?|owed|balance|baaki|outstanding|due)\b/i;

// Live, 19 Dec 2026: "Suresh ko payment link bhejo" taught it "Suresh is a customer of the shop".
const SAYS_NOTHING = /^[\p{L}\p{M} .']+ is (a|an|one of the) (\w+ )?customers?( (of|at|in) (the|this|your|our) (shop|store))?[.!]?$/iu;
/** Munshi is the assistant's own name, which the model once took for the owner's. */
const CALLS_OWNER_MUNSHI = /\b(called|named|name is|addressed as|known as)\s+(as\s+)?["']?munshi\b/i;

/** Whether a fact may be remembered: one sentence of sensible length that says something, and nothing the ledger owns. */
export function keepable(fact: string): boolean {
  const f = fact.trim();
  return f.length >= 8 && f.length <= 300 && !LEDGER_WORDS.test(f) && !SAYS_NOTHING.test(f) && !CALLS_OWNER_MUNSHI.test(f);
}

/** Whether a message could hold a lasting fact at all: a plain "haan" or "ok" can't. */
export function worthLearning(ownerText: string): boolean {
  const text = ownerText.trim();
  if (!text || plainYesNo(text) !== null) return false;
  return text.split(/\s+/).length >= 3;
}

const RULES = `You keep the long-term memory of Munshi, the bookkeeping assistant of a shop. From the latest exchange, find lasting facts worth remembering for future conversations:
- who a customer is and how they relate to others ("Ramesh is the husband of Lakshmi, the owner's neighbour");
- how a customer likes to be contacted or reminded, their language, when they usually come in;
- how the owner likes Munshi to work, what to call them, and lasting facts about the shop (timings, holidays, the wholesaler they prefer). "Munshi" is the assistant's name, never the owner's.
Never remember: amounts, balances, prices, quantities, stock levels, single transactions or dates of them, anything true only today, phone numbers, or anything only Munshi said that the owner didn't confirm. A question or a command usually teaches nothing. Never add a fact about a customer the owner didn't name in this message, or one that says no more than that someone is a customer.
Compare with the known facts. If the exchange adds a new lasting fact, "add" it. If it changes a known fact, "update" that fact's id with the whole corrected fact. If the owner says a known fact is no longer true, "delete" its id. Otherwise return nothing. Most exchanges (recording udhaar, payments, stock) hold nothing to remember.
Write each fact as one short English sentence in the third person, keeping every name and relation the owner said. "about" is the customer's name exactly as in the customer list, or null for the owner or the shop.
Reply with JSON only, no other words: {"memory": [{"op": "add", "fact": "...", "about": "Ramesh"}, {"op": "update", "id": "f1", "fact": "...", "about": null}, {"op": "delete", "id": "f2"}]}. An empty list when there is nothing to remember.`;

/** The prompt, with known facts under short ids (f1, f2...) so the model never has to copy a uuid. */
export function memoryPrompt(turn: { owner: string; reply: string }, known: KnownFact[], customers: string[]) {
  const facts = known.length ? known.map((k, i) => `f${i + 1}: ${k.fact}${k.about ? ` (about ${k.about})` : ""}`).join("\n") : "(none)";
  return [
    `Known facts:\n${facts}`,
    `Customers: ${customers.length ? customers.join(", ") : "(none)"}`,
    `Latest exchange:\nOwner: ${turn.owner.slice(0, 1000)}\nMunshi: ${turn.reply.slice(0, 600)}`,
  ].join("\n\n");
}

const norm = (s: string) => s.trim().toLowerCase().replace(/[.!\s]+$/g, "");

/**
 * The model's answer as operations Munshi can safely apply: valid JSON (fenced or not), ids it was
 * shown, facts it may keep, "about" one of the shop's customers, and no fact it already holds.
 * With `named` (the customers in the owner's message), a new fact about anyone else is dropped:
 * live, "Ramesh kab pay karta hai?" saved a second copy of what Munshi knew about Fatima.
 */
export function parseMemoryOps(text: string, known: KnownFact[], customers: string[], named?: string[]): MemoryOp[] {
  const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return [];
  }
  const list = (parsed as { memory?: unknown } | null)?.memory;
  if (!Array.isArray(list)) return [];
  const byShortId = new Map(known.map((k, i) => [`f${i + 1}`, k]));
  const customerName = (about: unknown) => (typeof about === "string" ? (customers.find((c) => norm(c) === norm(about)) ?? null) : null);
  const held = new Set(known.map((k) => norm(k.fact)));
  const spokenOf = named && new Set(named.map(norm));
  const unspoken = (fact: string, about: string | null) =>
    !!spokenOf && ((about !== null && !spokenOf.has(norm(about))) || (about === null && customers.some((c) => !spokenOf.has(norm(c)) && ` ${norm(fact)} `.includes(` ${norm(c)} `))));
  const ops: MemoryOp[] = [];
  // At most five changes from one exchange, counting only the ones that pass the checks.
  for (const item of list.slice(0, 20)) {
    if (ops.length >= 5) break;
    if (!item || typeof item !== "object") continue;
    const { op, id, fact, about } = item as Record<string, unknown>;
    const target = typeof id === "string" ? byShortId.get(id.trim()) : undefined;
    if (op === "delete" && target) ops.push({ op: "delete", id: target.id });
    else if (op === "update" && target && typeof fact === "string" && keepable(fact) && norm(fact) !== norm(target.fact)) {
      ops.push({ op: "update", id: target.id, fact: fact.trim(), about: customerName(about) ?? target.about });
    } else if (op === "add" && typeof fact === "string" && keepable(fact) && !held.has(norm(fact)) && !unspoken(fact, customerName(about))) {
      held.add(norm(fact));
      ops.push({ op: "add", fact: fact.trim(), about: customerName(about) });
    }
  }
  return ops;
}

/** Asks the model what this exchange teaches, as safe operations. Never throws: learning is a bonus. */
export async function learnFromExchange(
  model: LanguageModel,
  turn: { owner: string; reply: string },
  known: KnownFact[],
  customers: string[],
  /** The customers the owner's message names, aliases included. Worked out from their names when left out. */
  named: string[] = findMentions(turn.owner, customers.map((name) => ({ name, aliases: [] })), []).flatMap((m) => m.customers),
): Promise<MemoryOp[]> {
  if (!worthLearning(turn.owner)) return [];
  try {
    const { text } = await generateText({
      model,
      system: RULES,
      prompt: memoryPrompt(turn, known, customers),
      temperature: 0,
      maxOutputTokens: 800,
      // Sarvam thinks before answering, and the thinking eats the budget: this is a quick judgement.
      providerOptions: { sarvam: { reasoningEffort: "none" } },
    });
    if (process.env.MUNSHI_DEBUG_MEMORY) console.debug("[munshi] memory model said:", text);
    return parseMemoryOps(text, known, customers, named);
  } catch (error) {
    console.warn("[munshi] memory learning failed:", error instanceof Error ? error.message : error);
    return [];
  }
}

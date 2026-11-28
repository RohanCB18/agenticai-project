import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { learnFromTurn, recallNote } from "./memory";

// Learning memory end to end: real Sarvam deciding what to remember, real gte-small embeddings,
// and the local database (the seeded shop with its customer Ramesh). MEMORY_LIVE=1 with
// SARVAM_API_KEY, SUPABASE_EMBED_KEY (and SUPABASE_EMBED_URL when the local stack doesn't serve
// the embed function), and the local Supabase. Puts the shop's memories back afterwards.

const live = process.env.MEMORY_LIVE === "1";
const db = live ? createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } }) : null!;
let merchantId = "";
let before: { id: string; fact: string; customer_id: string | null; evidence: string | null }[] = [];
const started = new Date().toISOString();

/** Ramesh's facts as they stand now. */
async function rameshFacts() {
  const { data } = await db.from("memories").select("fact, origin, customers!inner(name)").eq("merchant_id", merchantId).ilike("customers.name", "ramesh%");
  return ((data ?? []) as { fact: string }[]).map((f) => f.fact);
}

describe.skipIf(!live)("memory that learns", () => {
  beforeAll(async () => {
    const { data: shop } = await db.from("merchants").select("id").eq("owner_id", "11111111-1111-1111-1111-111111111111").single();
    merchantId = shop!.id as string;
    const { data } = await db.from("memories").select("id, fact, customer_id, evidence").eq("merchant_id", merchantId);
    before = (data ?? []) as typeof before;
  });

  afterAll(async () => {
    if (!merchantId) return;
    await db.from("memories").delete().eq("merchant_id", merchantId).gte("created_at", started);
    // Back as they were; the embedding is made again from the fact when next needed.
    for (const m of before) await db.from("memories").update({ fact: m.fact, customer_id: m.customer_id, evidence: m.evidence, embedding: null }).eq("id", m.id);
  });

  it("learns a lasting fact, refuses an amount, follows a change, and recalls by meaning", { timeout: 180_000 }, async () => {
    const first = await learnFromTurn(db, merchantId, {
      owner: "Ramesh mere padosi Lakshmi ke pati hain. Unko reminder WhatsApp pe bhejna, call mat karna",
      reply: "Theek hai, yaad rakhunga.",
      source: "telegram",
    });
    console.info("1:", first, await rameshFacts());
    // Added, or folded into a fact about Ramesh it already held: either way, Ramesh's facts say WhatsApp.
    expect(first.added + first.updated).toBeGreaterThan(0);
    expect((await rameshFacts()).join(" ")).toMatch(/whatsapp/i);

    const money = await learnFromTurn(db, merchantId, { owner: "Ramesh ko 500 rupaye udhaar diya chawal ke liye", reply: "Ramesh ke khate mein ₹500 likh diya.", source: "telegram" });
    console.info("2:", money, await rameshFacts());
    expect((await rameshFacts()).every((f) => !/₹|500|udhaar/i.test(f))).toBe(true);

    const change = await learnFromTurn(db, merchantId, {
      owner: "Ramesh ab WhatsApp use nahi karta, unko reminder ke liye call hi karna",
      reply: "Theek hai.",
      source: "telegram",
    });
    console.info("3:", change, await rameshFacts());
    expect(change.updated + change.forgot + change.added).toBeGreaterThan(0);

    const note = await recallNote(db, merchantId, "Ramesh ko payment ka reminder kaise bhejun?", ["Ramesh"]);
    console.info("recall:", note);
    expect(note).toMatch(/Ramesh/);
    expect(note).toMatch(/call/i);
  });
});

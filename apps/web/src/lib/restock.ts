import "server-only";
import {
  type KhataStore,
  lowProducts,
  nextToRunLow,
  paiseOf,
  type Product,
  readQuote,
  type RestockAdvice,
  restockAdviceText,
  restockAlert,
  restockItems,
  restockOrdered,
  runRestockAgent,
  type Supplier,
  type SupplierAgent,
  type SupplierOrder,
  type SupplierQuote,
  topUpItem,
} from "@munshi/agents";
import type { SupabaseClient } from "@supabase/supabase-js";
import { telegramSender } from "@/lib/channels/telegram";
import { rememberInThread } from "@/lib/channels/history";
import type { ApprovalLabels, LinkButton, MessagingChannel } from "@/lib/channels/types";
import { whatsappSender } from "@/lib/channels/whatsapp";
import { payoutsConfigured } from "@/lib/cashfree-payouts";
import { createSupabaseKhataStore } from "@/lib/khata-store";
import { recallNote } from "@/lib/memory";
import { configuredModel, modelConfigured } from "@/lib/model";
import { configuredSupplier } from "@/lib/supplier";
import { flushTraces, traced } from "@/lib/telemetry";

// Restocking on Munshi's own initiative, end to end. When something falls to the alert level the
// owner set, Munshi asks once on their chat app with the wholesaler's signed quote; one "haan"
// places exactly that order and pays the supplier from the shop's Cashfree balance (Payouts), or,
// when the balance can't, sends a Cashfree page to pay (Easy Split). Asked again for the same
// product only after 3 days, so a low item doesn't nag after every message, or sooner once stock
// has come in for it and it runs low again.
//
// What to order is worked out by the restock agent (packages/agents/src/restock-agent.ts), in the
// background (workflows/restock-agent.ts) since it takes longer than a chat turn has. While it
// thinks, a "hold" keeps the next sale from starting it again. When it can't decide, the fixed
// rule (askToRestock) asks instead, so the owner always hears.
//
// Each ask is a row in `approvals` (action purchase_order, payload.kind "restock"): pending until
// the owner taps, then executed, rejected, failed or expired, like the other approvals.

export const RESTOCK_APPROVAL_PREFIX = "rst-";
const DAY_MS = 24 * 60 * 60_000;
const ASK_AGAIN_AFTER_MS = 3 * DAY_MS;
/** "I'd wait for now" is looked at again after a day: a big sale can change it. */
const WAIT_AGAIN_AFTER_MS = DAY_MS;
/** A hold older than this belongs to a run that died: it no longer keeps anything from being asked. */
const HOLD_MS = 10 * 60_000;
/** Time for the agent to think, well inside one background step. */
const AGENT_BUDGET_MS = 120_000;

/** What a restock row in `approvals` carries. */
export type RestockPayload = {
  kind?: string;
  productIds?: string[];
  quoteId?: string | null;
  quoteExpired?: boolean;
  /** The agent is still working out what to order. */
  holding?: boolean;
  /** The agent decided to wait. */
  waited?: boolean;
};

/** Whether an earlier ask still speaks for its products, so they aren't asked about again. */
export function stillCounts(payload: RestockPayload, at: Date, now: Date): boolean {
  if (payload.kind !== "restock" || payload.quoteExpired) return false;
  const age = now.getTime() - at.getTime();
  if (payload.holding) return age < HOLD_MS;
  if (payload.waited) return age < WAIT_AGAIN_AFTER_MS;
  return true;
}

export type NewAsk = { productIds: string[]; quoteId: string | null; totalPaise: number | null; summary: string; expiresAt: Date; offered: boolean; waited?: boolean };

export type RestockRequest = { id: string; quoteId: string | null; expiresAt: string };

/** Where restock asks are kept. */
export interface RestockBook {
  /** Products asked about since then, except on a quote that ran out before the owner answered. */
  askedSince(since: Date): Promise<Set<string>>;
  open(request: NewAsk): Promise<string>;
  /** Keeps these products from being asked about while the agent works out what to order. */
  hold(productIds: string[]): Promise<string>;
  /** The products a hold is for. Null once it was settled or let go. */
  held(id: string): Promise<Set<string> | null>;
  /** Turns a hold into the ask. False when that was done already (a background step that ran twice). */
  settle(id: string, request: NewAsk): Promise<boolean>;
  /** Products the owner was told, since then, that Munshi would wait on. */
  waitingSince(since: Date): Promise<Set<string>>;
  /** The latest asks and what became of them, newest first. */
  answers(limit: number): Promise<{ at: Date; productIds: string[]; status: string }[]>;
  /** The ask, if it is still waiting for the owner. */
  pending(id: string): Promise<RestockRequest | null>;
  /** Waiting → approved. False when it was answered already (a double tap). */
  claim(id: string): Promise<boolean>;
  close(id: string, status: "rejected" | "executed" | "failed" | "expired", note?: Record<string, unknown>): Promise<void>;
}

/** The owner's linked chat apps. */
export interface OwnerChats {
  readonly count: number;
  ask(text: string, approvalId: string, labels: ApprovalLabels): Promise<void>;
  tell(text: string, buttons?: LinkButton[]): Promise<void>;
}

/** `fromBalance`: Cashfree Payouts is set up, so a "haan" pays from the shop's balance. */
export type RestockDeps = { store: KhataStore; book: RestockBook; chats: OwnerChats; supplier?: SupplierAgent; shopName: string; fromBalance?: boolean; now?: Date };

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The supplier Munshi can pay for this wholesaler: one the owner added and confirmed. */
async function payeeFor(store: KhataStore, wholesaler: string): Promise<Supplier | undefined> {
  return (await store.listSuppliers()).find((s) => s.verified && s.account && sameName(s.name, wholesaler));
}

/** How many of the next-to-run-low products a short order may be filled with. */
const MAX_FILL = 8;

/**
 * A quote under the wholesaler's minimum order, filled with what runs low next (closest to its
 * alert level first), as an owner would add the dal that's nearly due rather than skip the order.
 * The wholesaler prices everything: one quote with every candidate shows what each adds, then the
 * fewest that reach the minimum are quoted again, and that quote is what "haan" orders. `added` is
 * empty, and the short quote kept, when nothing the wholesaler sells can fill it.
 */
export async function fillToMinimum(
  supplier: SupplierAgent,
  shopName: string,
  low: Product[],
  products: Product[],
  short: SupplierQuote,
): Promise<{ quote: SupplierQuote; added: Product[] }> {
  const candidates = nextToRunLow(products, new Set(low.map((p) => p.id))).slice(0, MAX_FILL);
  if (candidates.length === 0) return { quote: short, added: [] };
  const base = low.map(topUpItem);
  const probe = await supplier.quote([...base, ...candidates.map(topUpItem)], shopName);
  if (!probe.quoteId || !probe.meetsMinimum) return { quote: short, added: [] };

  const minimum = paiseOf(probe.minimumOrder) ?? Number.POSITIVE_INFINITY;
  const lineFor = (p: Product) => probe.lines.find((l) => (l.requested ?? l.item).trim().toLowerCase() === p.name.trim().toLowerCase());
  const sold = candidates.filter((p) => lineFor(p)); // the ones the wholesaler can send
  const added: Product[] = [];
  let total = short.totalPaise;
  for (const p of sold) {
    if (total >= minimum) break;
    const line = lineFor(p)!;
    added.push(p);
    total += line.amountPaise ?? paiseOf(line.amount) ?? 0;
  }
  // Every candidate was needed and the wholesaler sells them all: the probe is that exact order.
  if (added.length === candidates.length) return { quote: probe, added };
  const quote = await supplier.quote([...base, ...added.map(topUpItem)], shopName);
  // A discount can take a just-enough total back under the minimum: then the fuller quote stands.
  return quote.quoteId && quote.meetsMinimum ? { quote, added } : { quote: probe, added: sold };
}

/**
 * Asks the owner about anything newly low, with the wholesaler's quote and a Haan button when it
 * can be ordered. An order under the wholesaler's minimum is filled with what runs low next.
 * "none" when there is nothing new to ask or nowhere to ask it.
 */
export async function askToRestock({ store, book, chats, supplier, shopName, fromBalance = false, now = new Date() }: RestockDeps, holdId?: string): Promise<"none" | "asked" | "told"> {
  if (chats.count === 0) return "none";
  const { fresh, products } = await newlyLow({ store, book, now }, holdId);
  if (fresh.length === 0) return "none";

  let quote: SupplierQuote | null = null;
  let added: Product[] = [];
  let problem: string | undefined;
  if (supplier) {
    try {
      quote = await supplier.quote(restockItems(fresh), shopName);
      if (quote.quoteId && !quote.meetsMinimum) ({ quote, added } = await fillToMinimum(supplier, shopName, fresh, products, quote));
    } catch (error) {
      console.warn("[munshi] restock quote failed:", error instanceof Error ? error.message : error);
      problem = `${supplier.name} didn't answer just now, so there's no quote yet. Say "jo khatam ho raha hai uska order do" to try again.`;
    }
  }
  const payee = quote ? await payeeFor(store, quote.supplier) : undefined;
  const { text, canOrder } = restockAlert(fresh, quote, payee ? { to: payee.account!, fromBalance } : null, problem, added);
  const id = await keepAsk(book, holdId, {
    productIds: fresh.map((p) => p.id),
    quoteId: canOrder ? quote!.quoteId! : null,
    totalPaise: canOrder ? quote!.totalPaise : null,
    summary: canOrder ? `Restock from ${quote!.supplier}: ${quote!.total}` : `Running low: ${fresh.map((p) => p.name).join(", ")}`,
    expiresAt: quote?.validUntil ? new Date(quote.validUntil) : new Date(now.getTime() + DAY_MS),
    offered: canOrder,
  });
  if (!id) return "none";
  const filledWith = added.length ? `, filled to the minimum with ${added.map((p) => p.name).join(", ")}` : "";
  console.info(`[munshi] restock ask ${id}: ${fresh.length} low, ${canOrder ? `quote ${quote!.total}${filledWith}` : "nothing to order"}`);
  if (!canOrder) {
    await chats.tell(text);
    return "told";
  }
  await chats.ask(text, `${RESTOCK_APPROVAL_PREFIX}${id}`, { yes: payee ? "✅ Haan, order + pay" : "✅ Haan, order karo", no: "❌ Nahi" });
  return "asked";
}

/** What is low and hasn't been asked about, or, for a hold, which of its products are still low. */
async function newlyLow({ store, book, now }: { store: KhataStore; book: RestockBook; now: Date }, holdId?: string) {
  const products = await store.listProducts();
  const low = lowProducts(products);
  if (holdId) {
    const held = await book.held(holdId);
    const fresh = held ? low.filter((p) => held.has(p.id)) : [];
    if (held && fresh.length === 0) await book.close(holdId, "expired", LET_GO); // stock came in meanwhile
    return { fresh, products };
  }
  if (low.length === 0) return { fresh: [], products };
  const asked = await book.askedSince(new Date(now.getTime() - ASK_AGAIN_AFTER_MS));
  return { fresh: low.filter((p) => !asked.has(p.id)), products };
}

/** Marks a hold as never asked, so its products can be asked about again. */
const LET_GO = { holding: false, quoteExpired: true };

/** Saves an ask, in place of its hold if it has one. Null when that hold was settled before. */
async function keepAsk(book: RestockBook, holdId: string | undefined, ask: NewAsk): Promise<string | null> {
  if (!holdId) return book.open(ask);
  return (await book.settle(holdId, ask)) ? holdId : null;
}

/**
 * Tells the owner what the restock agent decided: the order it suggests, with its reasons and a
 * Haan button, or that it would wait. A wait it already told them about is kept to itself.
 */
export async function tellAdvice({ store, book, chats, fromBalance = false, now = new Date() }: Omit<RestockDeps, "supplier" | "shopName">, holdId: string, advice: RestockAdvice): Promise<"none" | "asked" | "told"> {
  const { fresh } = await newlyLow({ store, book, now }, holdId);
  if (fresh.length === 0) return "none";
  const quote = advice.action === "order" ? advice.quote : null;
  const waiting = quote ? null : await book.waitingSince(new Date(now.getTime() - ASK_AGAIN_AFTER_MS));
  const payee = quote ? await payeeFor(store, quote.supplier) : undefined;
  const text = restockAdviceText(fresh, advice, payee ? { to: payee.account!, fromBalance } : null);
  const id = await keepAsk(book, holdId, {
    productIds: fresh.map((p) => p.id),
    quoteId: quote?.quoteId ?? null,
    totalPaise: quote?.totalPaise ?? null,
    summary: quote ? `Restock from ${quote.supplier}: ${quote.total}` : `Waiting on ${fresh.map((p) => p.name).join(", ")}`,
    expiresAt: quote?.validUntil ? new Date(quote.validUntil) : new Date(now.getTime() + WAIT_AGAIN_AFTER_MS),
    offered: Boolean(quote),
    waited: !quote,
  });
  if (!id) return "none";
  const reasons = (list: RestockAdvice["order"]) => list.map((a) => `${a.product.name}: ${a.why}`);
  await store.audit("restock_advice", {
    approvalId: id,
    decision: advice.action,
    order: reasons(advice.order),
    left: reasons(advice.left),
    ...(quote ? { supplier: quote.supplier, totalPaise: quote.totalPaise } : {}),
    looked: [...new Set(advice.trail)],
    rounds: advice.rounds,
    sentBack: advice.sentBack,
  });
  if (quote) {
    await chats.ask(text, `${RESTOCK_APPROVAL_PREFIX}${id}`, { yes: payee ? "✅ Haan, order + pay" : "✅ Haan, order karo", no: "❌ Nahi" });
    return "asked";
  }
  if (fresh.every((p) => waiting!.has(p.id))) return "none";
  await chats.tell(text);
  return "told";
}

/** `paying`: a transfer from the balance is on its way, so the caller watches it to say when it lands. */
export type RestockAnswer = { text: string; buttons?: LinkButton[]; askAgain?: boolean; paying?: boolean };

/**
 * The owner's tap on a restock ask. "Haan" orders exactly the quote they were shown and, when the
 * supplier's account is set up, pays for it: from the Cashfree balance, or with a page to pay when
 * the balance can't. No further question.
 */
export async function answerRestock({ store, book, supplier, now = new Date() }: Omit<RestockDeps, "chats" | "shopName">, approvalId: string, approved: boolean): Promise<RestockAnswer> {
  const id = approvalId.slice(RESTOCK_APPROVAL_PREFIX.length);
  const request = await book.pending(id);
  if (!request) return { text: "That restock request was already answered or has expired." };
  if (!approved) {
    await book.close(id, "rejected");
    return { text: "Okay, not ordering. If it's still low, I'll ask again in 3 days." };
  }
  const quote = request.quoteId ? readQuote(request.quoteId) : null;
  if (!request.quoteId || !quote || quote.expiresAt <= now) {
    await book.close(id, "expired", { quoteExpired: true });
    return { text: "That quote has expired, so nothing was ordered. Here's a fresh one.", askAgain: true };
  }
  if (!supplier) {
    await book.close(id, "failed", { error: "no wholesaler connected" });
    return { text: "No wholesaler is connected to Munshi now, so nothing was ordered." };
  }
  if (!(await book.claim(id))) return { text: "That restock request was already answered." };

  let order: SupplierOrder;
  try {
    order = await supplier.order(request.quoteId);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    await book.close(id, "failed", { error: why.slice(0, 300) });
    return { text: `${supplier.name} didn't take the order (${why}). Nothing was ordered or paid.` };
  }
  // The wholesaler has the order now: a failure to keep our copy mustn't read as "not ordered".
  try {
    await store.saveSupplierOrder({ ...order, quoteId: request.quoteId });
  } catch (error) {
    console.error("[munshi] restock order placed but not saved:", error instanceof Error ? error.message : error);
  }
  await book.close(id, "executed", { orderId: order.orderId });
  await store.audit("restock_ordered", { approvalId: id, orderId: order.orderId, totalPaise: order.totalPaise });

  const payee = await payeeFor(store, order.supplier);
  if (!payee) return { text: restockOrdered(order, null) };
  try {
    const due = (await store.unpaidSupplierOrders(payee.name)).find((o) => o.orderRef === order.orderId);
    const payout = await store.paySupplier({ supplier: payee, amountPaise: order.totalPaise, supplierOrderId: due?.id });
    const to = payee.account!;
    if (payout.status === "success") return { text: restockOrdered(order, { status: "paid", to, utr: payout.utr }) };
    if (payout.status === "pending" && payout.paymentUrl) {
      return {
        text: restockOrdered(order, { status: "page", url: payout.paymentUrl, to, because: payout.reason }),
        buttons: [{ text: `Pay ${order.total} to ${order.supplier}`, url: payout.paymentUrl }],
      };
    }
    if (payout.status === "pending") return { text: restockOrdered(order, { status: "started", to }), paying: true };
    return { text: restockOrdered(order, { status: "failed", error: payout.reason ?? "Cashfree didn't pay it" }) };
  } catch (error) {
    console.error("[munshi] restock payment failed:", error instanceof Error ? error.message : error);
    return { text: restockOrdered(order, { status: "failed", error: "Cashfree didn't take the payment" }) };
  }
}

// ---------------------------------------------------------------- the database and chat apps

/**
 * The products a recent ask still covers. Stock coming in after the ask (a supplier's bill, a
 * delivery) ends it: an item restocked and then low again the same week is asked about again.
 */
export function stillAsked(asks: { productIds: string[]; at: string }[], stockIns: { productId: string; at: string }[]): Set<string> {
  const lastAsk = new Map<string, number>();
  for (const ask of asks) for (const id of ask.productIds) lastAsk.set(id, Math.max(lastAsk.get(id) ?? 0, Date.parse(ask.at)));
  for (const stockIn of stockIns) {
    const asked = lastAsk.get(stockIn.productId);
    if (asked !== undefined && Date.parse(stockIn.at) > asked) lastAsk.delete(stockIn.productId);
  }
  return new Set(lastAsk.keys());
}

export function supabaseRestockBook(admin: SupabaseClient, merchantId: string): RestockBook {
  const rows = () => admin.from("approvals").select("id, status, payload, expires_at, created_at").eq("merchant_id", merchantId).eq("action", "purchase_order");
  type Row = { id: string; status: string; payload: RestockPayload | null; expires_at: string; created_at: string };
  const rowFor = (ask: NewAsk) => ({
    // An ask with nothing to order is a notice: it is kept only so the product isn't asked about again.
    status: ask.offered ? "pending" : "expired",
    summary: ask.summary,
    payload: { kind: "restock", productIds: ask.productIds, quoteId: ask.quoteId, ...(ask.waited ? { waited: true } : {}) } satisfies RestockPayload,
    amount_paise: ask.totalPaise,
    expires_at: ask.expiresAt.toISOString(),
  });
  const insert = async (row: ReturnType<typeof rowFor> | (Omit<ReturnType<typeof rowFor>, "payload"> & { payload: RestockPayload })) => {
    const { data, error } = await admin
      .from("approvals")
      .insert({ merchant_id: merchantId, action: "purchase_order", requested_by: "restock", ...row })
      .select("id")
      .single();
    if (error || !data) throw new Error(`Save restock ask failed: ${error?.message}`);
    return data.id as string;
  };
  return {
    async askedSince(since) {
      const [{ data, error }, { data: stockIns }] = await Promise.all([
        rows().gte("created_at", since.toISOString()),
        admin.from("stock_movements").select("product_id, created_at").eq("merchant_id", merchantId).gt("delta", 0).gte("created_at", since.toISOString()),
      ]);
      if (error) throw new Error(`Read restock asks failed: ${error.message}`);
      const now = new Date();
      const asks = ((data ?? []) as Row[])
        .filter((row) => row.payload && stillCounts(row.payload, new Date(row.created_at), now))
        .map((row) => ({ productIds: row.payload?.productIds ?? [], at: row.created_at }));
      return stillAsked(asks, ((stockIns ?? []) as { product_id: string; created_at: string }[]).map((m) => ({ productId: m.product_id, at: m.created_at })));
    },
    open: (ask) => insert(rowFor(ask)),
    hold: (productIds) =>
      insert({
        status: "expired", // not an ask yet: nothing for the owner to answer
        summary: "Working out what to restock",
        payload: { kind: "restock", productIds, holding: true },
        amount_paise: null,
        expires_at: new Date(Date.now() + HOLD_MS).toISOString(),
      }),
    async held(id) {
      const { data } = await rows().eq("id", id).maybeSingle();
      const payload = (data as Row | null)?.payload;
      return payload?.kind === "restock" && payload.holding ? new Set(payload.productIds ?? []) : null;
    },
    async settle(id, ask) {
      // created_at moves to now: a typed "haan" answers the ask only if it came after Munshi's last reply.
      const { data, error } = await admin
        .from("approvals")
        .update({ ...rowFor(ask), created_at: new Date().toISOString() })
        .eq("id", id)
        .eq("merchant_id", merchantId)
        .eq("payload->>holding", "true")
        .select("id");
      if (error) throw new Error(`Save restock ask failed: ${error.message}`);
      return (data ?? []).length > 0;
    },
    async waitingSince(since) {
      const { data } = await rows().gte("created_at", since.toISOString());
      return new Set(((data ?? []) as Row[]).filter((row) => row.payload?.kind === "restock" && row.payload.waited).flatMap((row) => row.payload?.productIds ?? []));
    },
    async answers(limit) {
      const { data } = await rows().order("created_at", { ascending: false }).limit(limit * 3);
      return ((data ?? []) as Row[])
        .filter((row) => row.payload?.kind === "restock" && !row.payload.holding)
        .slice(0, limit)
        .map((row) => ({ at: new Date(row.created_at), productIds: row.payload?.productIds ?? [], status: row.status }));
    },
    async pending(id) {
      const { data } = await rows().eq("id", id).eq("status", "pending").maybeSingle();
      const row = data as Row | null;
      if (!row || row.payload?.kind !== "restock") return null;
      return { id: row.id, quoteId: row.payload.quoteId ?? null, expiresAt: row.expires_at };
    },
    async claim(id) {
      const { data } = await admin
        .from("approvals")
        .update({ status: "approved", decided_at: new Date().toISOString() })
        .eq("id", id)
        .eq("merchant_id", merchantId)
        .eq("status", "pending")
        .select("id");
      return (data ?? []).length > 0;
    },
    async close(id, status, note) {
      const { data } = await rows().eq("id", id).maybeSingle();
      const payload = { ...((data as Row | null)?.payload ?? {}), ...note };
      await admin
        .from("approvals")
        .update({ status, payload, ...(status === "rejected" ? { decided_at: new Date().toISOString() } : {}) })
        .eq("id", id)
        .eq("merchant_id", merchantId);
    },
  };
}

const SENDERS = { telegram: telegramSender, whatsapp: whatsappSender };

export async function linkedChats(admin: SupabaseClient, merchantId: string): Promise<OwnerChats> {
  const { data } = await admin.from("channel_links").select("channel, external_user_id").eq("merchant_id", merchantId);
  const links = (data ?? []) as { channel: MessagingChannel; external_user_id: string }[];
  // Each message sent is also kept in that chat's history, so the owner's reply is read knowing it.
  const each = async (text: string, send: (link: (typeof links)[number]) => Promise<void>) => {
    for (const link of links) {
      try {
        await send(link);
        await rememberInThread(admin, merchantId, link.channel, { munshi: text });
      } catch (error) {
        console.error("[munshi] restock message failed:", error);
      }
    }
  };
  return {
    count: links.length,
    ask: (text, approvalId, labels) => each(text, (l) => SENDERS[l.channel].sendApproval(l.external_user_id, text, approvalId, labels)),
    tell: (text, buttons) => each(text, (l) => SENDERS[l.channel].sendText(l.external_user_id, text, buttons)),
  };
}

function storeFor(admin: SupabaseClient, merchantId: string) {
  return createSupabaseKhataStore(admin, merchantId, { source: "telegram", actor: "restock" });
}

async function depsFor(admin: SupabaseClient, merchantId: string): Promise<RestockDeps> {
  const [chats, { data: shop }] = await Promise.all([linkedChats(admin, merchantId), admin.from("merchants").select("shop_name").eq("id", merchantId).single()]);
  return {
    store: storeFor(admin, merchantId),
    book: supabaseRestockBook(admin, merchantId),
    chats,
    supplier: configuredSupplier(),
    shopName: shop?.shop_name ?? "Shop",
    fromBalance: payoutsConfigured(),
  };
}

/** MUNSHI_RESTOCK_AGENT=off goes back to the fixed rule, without a deploy of code. */
const agentOn = (supplier: SupplierAgent | undefined) => Boolean(supplier) && modelConfigured() && process.env.MUNSHI_RESTOCK_AGENT !== "off";

/** Starts the restock agent in the background for what is newly low. */
async function startAgent(deps: RestockDeps, merchantId: string): Promise<"none" | "thinking" | "failed"> {
  const { fresh } = await newlyLow({ store: deps.store, book: deps.book, now: new Date() });
  if (fresh.length === 0) return "none";
  const holdId = await deps.book.hold(fresh.map((p) => p.id));
  try {
    const [{ start }, { restockAgent }] = await Promise.all([import("workflow/api"), import("@/workflows/restock-agent")]);
    await start(restockAgent, [{ merchantId, holdId }]);
    return "thinking";
  } catch (error) {
    console.error("[munshi] couldn't start the restock agent:", error instanceof Error ? error.message : error);
    await deps.book.close(holdId, "expired", LET_GO);
    return "failed";
  }
}

/** The restock agent's decision for what a hold is about. Null when it couldn't decide. Never throws. */
export async function thinkAboutRestock(admin: SupabaseClient, merchantId: string, holdId: string): Promise<RestockAdvice | null> {
  const started = Date.now();
  try {
    const { store, book, supplier, shopName } = await depsFor(admin, merchantId);
    if (!supplier) return null;
    const { fresh, products } = await newlyLow({ store, book, now: new Date() }, holdId);
    if (fresh.length === 0) return null;
    const advice = await traced({ merchantId, channel: "restock", reason: "agent" }, () =>
      runRestockAgent({
        model: configuredModel(),
        store,
        supplier,
        shopName,
        low: fresh,
        recall: (about) => recallNote(admin, merchantId, about, []),
        pastAnswers: async () => pastAnswers(await book.answers(8), products),
        abortSignal: AbortSignal.timeout(AGENT_BUDGET_MS),
      }),
    );
    const took = `${((Date.now() - started) / 1000).toFixed(1)} s`;
    if (!advice) console.warn(`[munshi] restock agent: no plan passed the checks in ${took}; using the fixed rule`);
    else console.info(`[munshi] restock agent: ${advice.action} in ${took}, ${advice.rounds} rounds, ${advice.sentBack} sent back; looked at ${advice.trail.join(", ")}`);
    return advice;
  } catch (error) {
    console.error("[munshi] restock agent failed; using the fixed rule:", error instanceof Error ? error.message : error);
    return null;
  } finally {
    await flushTraces();
  }
}

/** Tells the owner the agent's decision, or, without one, asks by the fixed rule. */
export async function finishRestock(admin: SupabaseClient, merchantId: string, holdId: string, advice: RestockAdvice | null) {
  const deps = await depsFor(admin, merchantId);
  return advice ? tellAdvice(deps, holdId, advice) : askToRestock(deps, holdId);
}

const ANSWERS: Record<string, string> = { executed: "ordered it", rejected: "said no", pending: "hasn't answered yet", failed: "said yes, but the order failed" };

/** "20 Dec: Poha, Rice: said no", for the agent to learn from. */
export function pastAnswers(answers: { at: Date; productIds: string[]; status: string }[], products: Product[]): string[] {
  return answers.flatMap(({ at, productIds, status }) => {
    const names = productIds.flatMap((id) => products.find((p) => p.id === id)?.name ?? []);
    const answer = ANSWERS[status];
    if (!answer || names.length === 0) return [];
    return [`${at.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })}: asked about ${names.join(", ")}, the owner ${answer}`];
  });
}

/**
 * After a turn, and every evening: has the restock agent look into anything newly low, or, when it
 * is off or can't start, asks by the fixed rule. Never throws.
 */
export async function alertLowStock(admin: SupabaseClient, merchantId: string) {
  try {
    const deps = await depsFor(admin, merchantId);
    if (deps.chats.count === 0) return "none";
    if (agentOn(deps.supplier)) {
      const started = await startAgent(deps, merchantId);
      if (started !== "failed") return started;
    }
    return await askToRestock(deps);
  } catch (error) {
    console.error("[munshi] low-stock check failed:", error instanceof Error ? error.message : error);
    return "none";
  }
}

/**
 * The restock ask a plain typed or spoken "haan" or "nahi" answers: the newest one still waiting,
 * if Munshi sent it after the chat's last reply (else the owner is answering that reply instead).
 * Its id with the prefix, as a tap would send it, or null.
 */
export async function pendingRestockAsk(admin: SupabaseClient, merchantId: string, after: Date | null): Promise<string | null> {
  let query = admin
    .from("approvals")
    .select("id, payload")
    .eq("merchant_id", merchantId)
    .eq("action", "purchase_order")
    .eq("status", "pending")
    .gt("expires_at", new Date().toISOString());
  if (after) query = query.gt("created_at", after.toISOString());
  const { data, error } = await query.order("created_at", { ascending: false }).limit(5);
  if (error) throw new Error(`Read restock asks failed: ${error.message}`);
  const ask = ((data ?? []) as { id: string; payload: { kind?: string } | null }[]).find((row) => row.payload?.kind === "restock");
  return ask ? `${RESTOCK_APPROVAL_PREFIX}${ask.id}` : null;
}

/** The owner tapped Haan or Nahi on a restock ask, or said it. */
export function decideRestock(admin: SupabaseClient, merchantId: string, approvalId: string, approved: boolean) {
  return answerRestock({ store: storeFor(admin, merchantId), book: supabaseRestockBook(admin, merchantId), supplier: configuredSupplier() }, approvalId, approved);
}

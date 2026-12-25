import { formatINR, Language, rupeesToPaise } from "@munshi/db";
import { type ModelMessage, tool } from "ai";
import { z } from "zod";
import {
  CHART_CODE_GUIDE,
  CHART_PERIODS,
  CHART_TOPICS,
  type ChartRunner,
  chartFiles,
  chartTotals,
  chartWindow,
  indianDay,
  NOTHING_TO_CHART,
  nothingToChart,
  salesChartSkipsUdhaar,
} from "./charts";
import { agreedAmount, amountInWords, asksHowMuch, lastOwnerText } from "./amounts";
import { paymentHabits } from "./habits";
import { restockItems } from "./restock";
import { coversHsn, type GstPassage, gstCitation, type KnowledgeBase, officialHsn, officialRates, sameGoods } from "./knowledge";
import { ownerWasAskedAboutRepeat } from "./threads";
import { rankByName } from "./match";
import { rankProducts, tooClose } from "./staples";
import type { Customer, KhataStore, Product, Supplier, SupplierAccount } from "./store";
import { askFor, latestQuoteId, type QuoteRequestItem, readQuote, SupplierError, type SupplierAgent, type SupplierQuote } from "./supplier";
import { saysByHand, saysNotCash } from "./outside-payment";
import { completedActions } from "./receipts";
import { PAID_BY, type PaidBy } from "./supplier-account";
import { planItems, planStock } from "./planning";
import { quantitiesInWords, quoteForShortage, unitSaid } from "./shortage";

const Rupees = z
  .number()
  .positive()
  .max(10_00_000)
  .describe("Amount in rupees, e.g. 450 or 129.50. Convert spoken numbers like 'saade chaar sau' to 450.");

type Resolved = { ok: true; customer: Customer } | { ok: false; result: Record<string, unknown> };
type Due = { ok: true; amountPaise: number } | { ok: false; result: Record<string, unknown> };

/**
 * What a customer owes, never below zero: money paid beyond the udhaar is an advance. Live, a
 * ₹200 payment on a ₹0 balance came back as "owes -₹200", and Munshi told the owner "baaki 0".
 */
function dues(outstandingPaise: number) {
  return outstandingPaise < 0 ? { nowOwes: formatINR(0), advance: formatINR(-outstandingPaise) } : { nowOwes: formatINR(outstandingPaise) };
}

const Phone = z
  .string()
  .regex(/^\+?[0-9 ]{10,15}$/)
  .describe("Indian mobile number, as the owner gave it");

const ConfirmedNew = z
  .boolean()
  .optional()
  .describe("Only after this tool returned possible_repeat and the owner then said it is a new entry. Ignored otherwise.");

// Repeats are checked against the ledger, not the chat. Live, the owner sent "Ramesh ne 200 diye"
// again after the first one was never saved; told to "never record the same entry twice", the
// model saw the earlier message and skipped it. Only the ledger knows what was really saved.
const REPEAT_WINDOW_MS = 15 * 60 * 1000;

/** The same entry for the same customer, saved in the last few minutes, if there is one. */
async function recentTwin(store: KhataStore, customer: Customer, kind: "credit_given" | "payment_received", amountPaise: number) {
  const now = Date.now();
  const twin = (await store.recentEntries(20, customer.id)).find(
    (entry) => entry.kind === kind && entry.amountPaise === amountPaise && now - Date.parse(entry.createdAt) < REPEAT_WINDOW_MS,
  );
  if (!twin) return null;
  const minutesAgo = Math.max(0, Math.round((now - Date.parse(twin.createdAt)) / 60_000));
  return {
    status: "possible_repeat",
    customer: customer.name,
    amount: formatINR(amountPaise),
    savedMinutesAgo: minutesAgo,
    hint: "The same entry was saved a few minutes ago. Ask the owner whether this is a new one. If they say yes, call again with confirmedNew: true.",
  };
}

/** What to collect: the requested amount, or the full balance. Never more than the customer owes. */
async function amountDue(store: KhataStore, customer: Customer, amount?: number): Promise<Due> {
  const [balance] = await store.balances(customer.id);
  const outstanding = balance?.outstandingPaise ?? 0;
  const amountPaise = amount ? rupeesToPaise(amount) : outstanding;
  if (outstanding <= 0 || amountPaise <= 0) {
    return {
      ok: false,
      result: {
        status: "nothing_due",
        customer: customer.name,
        ...(outstanding < 0 ? { advance: formatINR(-outstanding) } : {}),
        hint: "Tell the owner this customer owes nothing (and any advance they have), so there is nothing to collect. Don't ask for a phone number.",
      },
    };
  }
  if (amountPaise > outstanding) {
    return { ok: false, result: { status: "exceeds_balance", customer: customer.name, owes: formatINR(outstanding), requested: formatINR(amountPaise) } };
  }
  return { ok: true, amountPaise };
}

/**
 * What the owner is asked to approve for a payment link: the amount it will ask for, worked out
 * here, because the model often leaves it out ("their full balance" told the owner nothing).
 *
 * When no link can be made (an unknown or ambiguous customer, no phone number, nothing due),
 * there is nothing to approve: the tool runs at once and asks the owner what's missing. Live,
 * the owner approved "₹200 to Suresh" and only then heard Suresh had no number saved. Skipping
 * the button is safe because in those cases the tool creates no link and moves no money.
 */
export async function paymentLinkApproval(store: KhataStore, input: { customerName: string; amount?: number }) {
  const r = await resolveCustomer(store, input.customerName);
  if (!r.ok || !r.customer.phone) return "not-applicable" as const;
  const due = await amountDue(store, r.customer, input.amount);
  if (!due.ok) return "not-applicable" as const;
  return { type: "user-approval" as const, reason: `${formatINR(due.amountPaise)}${input.amount ? "" : " (full balance)"}` };
}

async function resolveCustomer(store: KhataStore, name: string): Promise<Resolved> {
  const matches = rankByName(name, await store.listCustomers());
  const [best, second] = matches;
  if (!best) {
    return { ok: false, result: { status: "customer_not_found", name, hint: "Ask the owner whether to add them as a new customer." } };
  }
  // Two close candidates (e.g. "Ramesh" and "Ramesh K"): never guess with someone's money.
  if (second && best.score - second.score < 0.1 && best.score < 1) {
    return {
      ok: false,
      result: { status: "ambiguous_customer", name, candidates: matches.slice(0, 3).map((m) => m.item.name), hint: "Ask the owner which one they meant." },
    };
  }
  return { ok: true, customer: best.item };
}

export type KhataToolOptions = {
  /**
   * Whether `confirmedNew` on a possible repeat really comes from the owner. Munshi's own model once
   * set it unasked, so by default it only counts when the chat shows the question was asked and
   * answered. MCP hosts don't send the chat; they show each write call to the owner instead.
   */
  repeatConfirmed?: (messages: ModelMessage[], customer: string, amount: string) => boolean;
  /** The wholesaler to restock from (an A2A agent). Without one, the supplier tools say so. */
  supplier?: SupplierAgent;
  /** Reference knowledge (official GST rates). Without it, lookupGst says so. */
  knowledge?: KnowledgeBase;
  /** Runs chart programs in a sandbox. Without it, makeChart says charts are off. */
  charts?: ChartRunner;
  /** Starts a lookup on the official GST portal in the background (a browser in a sandbox). */
  portal?: { start(question: string): Promise<void | "no_inbox"> };
};

const LEDGER_LABELS: Record<string, string> = { credit_given: "udhaar", payment_received: "payment" };

/** The entries an owner can correct, by the words the agent uses. */
const CORRECTABLE = { udhaar: "credit_given", payment: "payment_received", sale: "sale", expense: "expense", supplier_payment: "supplier_payment" } as const;

/** "6 Dec, 11:56 am" in India time. */
const indianTime = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });

/** How far back "payment aaya?" looks for a payment already in the khata. */
const RECENT_PAYMENT_MS = 7 * 86_400_000;

/** "12 Oct 2026" in India time: the day the owner would say, not the UTC one. */
const indianDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });

/** One GST entry for the model: the total rate, the official text it comes from, and where to read it. */
function gstEntry(p: GstPassage) {
  return {
    item: p.description,
    hsn: p.hsn,
    ...(p.gst === null ? {} : { gst: p.gst === 0 ? "0% (exempt)" : `${p.gst}%` }),
    citation: gstCitation(p),
    officialText: p.content,
    sources: p.sources.map((s) => ({ notification: s.title, inForceFrom: s.effectiveFrom, url: s.url })),
  };
}

const PAST_PAYMENTS_NOTE =
  "recentPayments are payments already made, each with its date. If the owner asks whether a supplier was paid, say which payment and on which date; never present an older payment as today's or as paying a newer order.";

// Where a supplier's account comes from: only the owner, in the dashboard. Said whenever one is missing.
const ADD_ACCOUNT_HINT =
  "Munshi can't add or change where money goes. Tell the owner to add the supplier's UPI ID or bank account in Munshi's dashboard (Suppliers), confirm it with the supplier, and then ask again.";

/** Everything owed to a supplier, with what waits on a payment page. */
const owedIn = (account: SupplierAccount) => [...account.due.map((o) => o.totalPaise), ...account.pages.map((p) => p.amountPaise)].reduce((sum, paise) => sum + paise, 0);

type ResolvedSupplier = { ok: true; supplier: Supplier } | { ok: false; result: Record<string, unknown> };

/** "Wholesaler ko kitna dena hai?" names nobody: it is about whoever the shop owes. */
const ANY_SUPPLIER = /^(?:the |my |our |all )?(?:wholesalers?|suppliers?|distributors?|dealers?|traders?|all|everyone|sab)$/i;

async function resolveSupplier(store: KhataStore, name: string): Promise<ResolvedSupplier> {
  const matches = rankByName(name, await store.listSuppliers());
  const [best, second] = matches;
  if (!best) return { ok: false, result: { status: "no_payout_account", supplier: name, hint: ADD_ACCOUNT_HINT } };
  if (second && best.score - second.score < 0.1 && best.score < 1) {
    return { ok: false, result: { status: "ambiguous_supplier", name, candidates: matches.slice(0, 3).map((m) => m.item.name), hint: "Ask the owner which one they meant." } };
  }
  return { ok: true, supplier: best.item };
}

type PaidSupplier = { id: string | null; name: string };

/**
 * The supplier the owner gave money to. Unlike paying one, this needs no account: a wholesaler known
 * only from the shop's orders counts too, and "wholesaler ko 500 diye" is whoever is owed.
 */
async function resolvePaidSupplier(store: KhataStore, name: string | undefined, connected?: string): Promise<{ ok: true; supplier: PaidSupplier } | { ok: false; result: Record<string, unknown> }> {
  const known: (PaidSupplier & { aliases: string[] })[] = (await store.listSuppliers()).map((s) => ({ id: s.id, name: s.name, aliases: s.aliases }));
  const ordered = ((await store.recentSupplierOrders?.(50)) ?? []).map((o) => o.supplier);
  for (const other of [...ordered, ...(connected ? [connected] : [])]) {
    if (!known.some((s) => s.name.toLowerCase() === other.toLowerCase())) known.push({ id: null, name: other, aliases: [] });
  }
  const which = (names: string[]) => ({ ok: false as const, result: { status: "ambiguous_supplier", candidates: names, hint: "Nothing is saved yet. Ask the owner which supplier they gave the money to, then call this again." } });
  if (!name || ANY_SUPPLIER.test(name.trim())) {
    if (known.length === 1) return { ok: true, supplier: known[0]! };
    const owed = await Promise.all(known.map(async (s) => owedIn(await store.supplierAccount(s.name))));
    const owing = known.filter((_, i) => owed[i]! > 0);
    return owing.length === 1 ? { ok: true, supplier: owing[0]! } : which(known.slice(0, 5).map((s) => s.name));
  }
  const matches = rankByName(name, known);
  const [best, second] = matches;
  if (!best) {
    return {
      ok: false,
      result: {
        status: "supplier_not_found",
        supplier: name,
        suppliers: known.slice(0, 5).map((s) => s.name),
        hint: "Nothing is saved: Munshi knows no supplier by that name. Say so, and ask the owner whether they meant one of these suppliers or it was a shop expense.",
      },
    };
  }
  if (second && best.score - second.score < 0.1 && best.score < 1) return which(matches.slice(0, 3).map((m) => m.item.name));
  return { ok: true, supplier: best.item };
}

/** How far back a payment Munshi itself made is taken for the one the owner is telling it about. */
const MUNSHI_PAID_MS = 24 * 3_600_000;

/**
 * The same money, already in the books: told to Munshi minutes ago, or paid by Munshi itself through
 * Cashfree in the last day. Saved again, it would come off what the shop owes twice.
 */
async function recentSupplierTwin(store: KhataStore, supplier: PaidSupplier, amountPaise: number, byHand: boolean) {
  if (!supplier.id) return null;
  const now = Date.now();
  const same = { status: "possible_repeat", supplier: supplier.name, amount: formatINR(amountPaise) };
  const told = (await store.recentEntries(100)).find(
    (e) => e.kind === "supplier_payment" && e.source !== "webhook" && e.supplierId === supplier.id && e.amountPaise === amountPaise && now - Date.parse(e.createdAt) < REPEAT_WINDOW_MS,
  );
  if (told) {
    return {
      ...same,
      savedMinutesAgo: Math.max(0, Math.round((now - Date.parse(told.createdAt)) / 60_000)),
      hint: "The same payment was saved a few minutes ago. Ask the owner whether this is a new one. If they say yes, call again with confirmedNew: true.",
    };
  }
  // A page nobody has paid yet isn't a payment. But "1,462 de diye" may well be the owner saying they
  // paid on it, and Cashfree will count that by itself: only money handed over is surely another payment.
  const pages = (await store.supplierAccount(supplier.name)).pages.map((p) => p.amountPaise);
  if (!byHand && pages.includes(amountPaise)) {
    return {
      ...same,
      openPaymentPage: same.amount,
      hint: "Nothing is saved yet. Munshi had sent the owner a Cashfree payment page for exactly this amount, and Cashfree hasn't reported it paid. Ask whether they paid on that page (then there is nothing to save: Munshi counts it by itself when Cashfree confirms) or gave the money separately, like cash. If separately, call again with confirmedNew: true.",
    };
  }
  const sent = ((await store.recentSupplierPayouts?.(supplier.id)) ?? []).find(
    (p) => !p.paidBy && p.amountPaise === amountPaise && (p.status === "success" || (p.status === "pending" && !pages.includes(p.amountPaise))) && now - Date.parse(p.at) < MUNSHI_PAID_MS,
  );
  if (!sent) return null;
  return {
    ...same,
    munshiPaidAt: indianTime(sent.at),
    hint: "Munshi itself paid this supplier the same amount through Cashfree at munshiPaidAt, and that is already counted. Ask the owner whether this is another payment they made themselves. If they say yes, call again with confirmedNew: true.",
  };
}

/** An order with no delivery on record after this long isn't what "when will it come?" is about. */
const ORDER_COMING_MS = 7 * 86_400_000;

const NO_SUPPLIER = { status: "no_supplier", hint: "Tell the owner no wholesaler is connected to Munshi yet." };

/**
 * A quote under the wholesaler's minimum can't be ordered. Live, "Total ₹750. Order karun?" got a
 * "haan" and a button, and only then "order place nahi ho saka".
 */
export function belowMinimumHint(quote: SupplierQuote) {
  const minimumPaise = (amountInWords(quote.minimumOrder) ?? 0) * 100;
  const only = quote.lines.length === 1 ? quote.lines[0]! : null;
  const enough = only && quote.totalPaise > 0 && minimumPaise > quote.totalPaise ? Math.ceil((only.quantity * minimumPaise) / quote.totalPaise) : null;
  return `This can't be ordered yet: it is ${quote.total} and ${quote.supplier} takes orders from ${quote.minimumOrder}. Say so, and never ask whether to order it as it is. ${
    enough ? `End with one yes-or-no question, whether to make it ${enough} ${only!.unit}` : "Ask what else to add"
  }. When they answer, call askSupplierQuote again with everything they want.`;
}

/**
 * The one yes-or-no question to ask before paying a supplier: about the amount the owner named,
 * or the whole due if they named none. Live, "Sharma Traders ko 100 rupaye payment kar do" got
 * "poora 3,900 payment karun?", and "haan" paid ₹3,900.
 */
export function payQuestionHint(askedPaise: number | null, duePaise: number, waitingPaise = 0) {
  const then = "Only if they say yes, call paySupplier with that amount; the owner then approves it with a button.";
  if (askedPaise === null && waitingPaise > 0) {
    const waiting = formatINR(waitingPaise);
    const page = `${waiting} is waiting on a payment page Munshi already sent, not paid yet`;
    if (duePaise === 0) return `Tell the owner ${waiting} is still owed: ${page}. Ask them to pay on that page (it is on the Suppliers page of the dashboard too). Don't offer to pay it another way: it could be paid twice.`;
    return `Tell the owner ${formatINR(duePaise + waitingPaise)} is owed in all, and that ${page}. Then say where a payment would go and ask one yes-or-no question: whether to pay the other ${formatINR(duePaise)} now. ${then}`;
  }
  if (askedPaise === null) {
    if (duePaise === 0) return "Nothing is due to this supplier. Tell the owner, and ask how much to pay if they still want to.";
    return `Tell the owner ${formatINR(duePaise)} is due and where it would go, then ask one yes-or-no question: whether to pay ${formatINR(duePaise)}. ${then}`;
  }
  const asked = formatINR(askedPaise);
  const waits = waitingPaise > 0 ? `, as ${formatINR(waitingPaise)} waits on a payment page already sent` : "";
  const over = askedPaise > duePaise ? ` It is more than the ${formatINR(duePaise)} due${waits}: say so.` : "";
  return `The owner asked to pay ${asked}. Say where it would go (you may mention the ${formatINR(duePaise + waitingPaise)} ${waitingPaise > 0 ? "owed in all" : "due"}), then ask one yes-or-no question about paying ${asked}, never a different amount: don't offer the whole due instead, even if you did before.${over} ${then}`;
}

const HSN_CODE = /^\d{4}(\s?\d{2}){0,2}$/;

type GstOption = { gst: string; gstRate: number; item: string | null; citation: string | null };
type BulkTagOutcome =
  | { kind: "tagged"; product: string; hsn: string; gst: string; citation: string | null }
  | { kind: "choose_rate"; product: string; hsn: string; options: GstOption[] }
  | { kind: "unconfirmed"; product: string; hsn: string; goods: string; officialFor: { hsn: string | null; item: string | null }[] }
  | { kind: "already_tagged"; product: string }
  | { kind: "not_found"; productName: string }
  | { kind: "unavailable"; product: string };

/**
 * One product of tagAllProducts. The model gives a code and what the goods are; the code counts
 * only if a top official entry for those goods carries it (live, a search for the bare name "Parle
 * G" found plastic scrap, and "Toor dal" found jaggery). The rate comes from that entry and its
 * loose or packed twin; if those differ, the owner chooses.
 */
async function tagOneProduct(store: KhataStore, knowledge: KnowledgeBase, products: Product[], item: { productName: string; hsn: string; goods: string }): Promise<BulkTagOutcome> {
  const matches = rankProducts(item.productName, products);
  const [match] = matches;
  if (!match || tooClose(matches)) return { kind: "not_found", productName: item.productName };
  const product = match.item.name;
  // A code with no rate yet (a bill gave the code, the official entries differ) still needs one.
  if (match.item.hsn && match.item.gstRate != null) return { kind: "already_tagged", product };

  const code = item.hsn.replace(/\s/g, "");
  let found: GstPassage[];
  let byName: GstPassage[];
  let forCode: GstPassage[];
  try {
    [found, byName, forCode] = await Promise.all([
      knowledge.searchGst(item.goods, 8),
      knowledge.searchGst(`${product} ${item.goods}`, 8),
      knowledge.searchGst(`${code} ${item.goods}`, 10),
    ]);
  } catch (error) {
    console.error("[munshi] GST lookup failed:", error instanceof Error ? error.message : error);
    return { kind: "unavailable", product };
  }
  // The best official entry for the goods must carry the code. Live, with any of the top five
  // allowed, "pulses split" confirmed 1106 (dal flour) for toor dal. The goods are also searched
  // with the product's own name: live, "vegetable oil" alone missed sunflower oil (1512).
  const confirmed = [found, byName]
    .map((list) => list.find((entry) => entry.gst !== null))
    .find((top) => top !== undefined && coversHsn(top, code));
  if (!confirmed) {
    return { kind: "unconfirmed", product, hsn: code, goods: item.goods, officialFor: found.slice(0, 3).map((e) => ({ hsn: e.hsn, item: e.description })) };
  }
  const seen = new Set<string>();
  const twins = [confirmed, ...found, ...byName, ...forCode].filter((e) => !seen.has(e.id) && (seen.add(e.id), coversHsn(e, code) && sameGoods(e, confirmed)));
  const rates = officialRates(twins);
  const kept = officialHsn(twins, code); // no sub-code finer than the notification lists
  if (rates.length > 1) {
    return { kind: "choose_rate", product, hsn: kept, options: rates.map((r) => ({ gst: `${r.rate}%`, gstRate: r.rate, item: r.item, citation: r.citation })) };
  }
  const [rate] = rates;
  const saved = await store.setProductGst(match.item.id, { hsn: kept, gstRate: rate!.rate, citation: rate!.citation });
  return { kind: "tagged", product: saved.name, hsn: kept, gst: `${rate!.rate}%`, citation: rate!.citation };
}

function supplierDown(name: string, error: unknown) {
  if (error instanceof SupplierError) return { status: error.code, supplier: name, message: error.message };
  console.error("[munshi] wholesaler agent call failed:", error instanceof Error ? error.message : error);
  return { status: "supplier_unavailable", supplier: name, hint: "The wholesaler's agent didn't answer. Tell the owner to try again in a few minutes." };
}

export function createKhataTools(store: KhataStore, shopName = "your shop", options: KhataToolOptions = {}) {
  const repeatConfirmed = options.repeatConfirmed ?? ownerWasAskedAboutRepeat;
  const { supplier, knowledge, charts, portal } = options;

  // Selling more than there is. These tools are made for one turn, and a sale is two calls, often at
  // once: updateStock for the goods, and recordSale or recordCredit for the money. Neither may be
  // saved without the other, so both check the stock as it was when the turn began.
  let opening: Promise<Product[]> | undefined;
  const openingStock = () => (opening ??= store.listProducts().then((products) => products.map((p) => ({ ...p }))));
  let stockCheck: Promise<unknown> | undefined;
  let short: Product | null = null;
  let stockRaised = false;
  let saleSaved = false;
  let shortageTold = false;

  // Live, the model saved a payment to a supplier, called the tool again for the same message, and asked
  // the owner whether the entry it had just made was a new one. Payments saved this turn, by supplier and amount.
  const givenThisTurn = new Map<string, Promise<Record<string, unknown>>>();

  async function saveGiven(to: PaidSupplier, amountPaise: number, paidBy: PaidBy, sureItIsNew: boolean, byHand: boolean): Promise<Record<string, unknown>> {
    const twin = sureItIsNew ? null : await recentSupplierTwin(store, to, amountPaise, byHand);
    if (twin) return twin;
    const { entry, closedPages } = await store.recordSupplierPayment({ supplier: to, amountPaise, paidBy });
    await store.audit("supplier_payment_recorded", { supplier: to.name, entryId: entry.id, amountPaise, paidBy: PAID_BY[paidBy], ...(closedPages.length ? { closedPages } : {}) });
    const account = await store.supplierAccount(to.name);
    const owed = formatINR(owedIn(account));
    const stillOpen = account.pages.some((p) => p.amountPaise === amountPaise);
    return {
      status: "recorded",
      entryId: entry.id,
      supplier: to.name,
      amount: formatINR(amountPaise),
      paid: PAID_BY[paidBy],
      shopOwes: owed,
      ...(account.advancePaise ? { paidBeyondOrders: formatINR(account.advancePaise) } : {}),
      ...(closedPages.length ? { closedPaymentPages: closedPages.map(formatINR) } : {}),
      hint: [
        `Saved. Tell the owner, speaking to them directly, that the ${formatINR(amountPaise)} they gave ${to.name} is written down, and that ${owed} is still to be paid to them.`,
        account.advancePaise ? `They have given ${formatINR(account.advancePaise)} more than the orders Munshi knows of: say it will come off the next order.` : "",
        closedPages.length ? `Munshi closed the payment page it had sent for ${closedPages.map(formatINR).join(" and ")}, so it isn't paid twice: say so.` : "",
        stillOpen ? `The payment page for ${formatINR(amountPaise)} is still open: tell them not to pay on it if this money was for the same order.` : "",
        "The money has already been given: end there, and don't offer or ask to pay or send anything.",
      ]
        .filter(Boolean)
        .join(" "),
    };
  }

  const quantity = (n: number, unit: string) => `${Number(n.toFixed(3))} ${unit}`;

  /** Nothing saved, what is left, and the wholesaler's quote to restock: told in full once a turn. */
  async function notEnough(product: Product, wanted: number) {
    short = product;
    const facts = { product: product.name, asked: quantity(wanted, product.unit), inStock: quantity(Math.max(0, product.stockQty), product.unit) };
    if (shortageTold) return { status: "not_saved", ...facts, hint: "Not saved either: there isn't enough stock for this sale. Reply from the not_enough_stock result." };
    shortageTold = true;
    const say = `Tell the owner there isn't that much ${product.name}: only ${facts.inStock} is left, not ${facts.asked}, so ${saleSaved ? "the stock was not changed, but the sale's money was already recorded: offer to remove it with correctEntry" : "the sale was NOT recorded"}. Never say it was sold or saved, and never call these tools again for it.`;
    const wrongCount = "If they say the shelf has more than Munshi thinks, correct the stock first with updateStock (reason correction), then record the sale.";
    const told = { status: "not_enough_stock", ...facts };
    if (!supplier) return { ...told, hint: `${say} Ask whether to sell what is left instead. ${wrongCount}` };
    try {
      const quote = await quoteForShortage(supplier, shopName, product, wanted);
      const canOrder = Boolean(quote.quoteId) && quote.meetsMinimum;
      return {
        ...told,
        supplier: quote.supplier,
        lines: quote.lines.map((l) => ({ item: l.item, quantity: `${l.quantity} ${l.unit}`, amount: l.amount, ...(l.note ? { note: l.note } : {}) })),
        unavailable: quote.unavailable,
        total: quote.total,
        deliverySlot: quote.deliverySlot,
        ...(canOrder ? { quoteId: quote.quoteId } : {}),
        ...(quote.lines.length && !quote.meetsMinimum ? { belowMinimum: `${quote.supplier} takes orders from ${quote.minimumOrder}` } : {}),
        hint: `${say} ${
          canOrder
            ? `Then, in the same reply, offer to restock: ${quote.supplier}'s quantity, total and delivery from this result, and end with one yes-or-no question, whether to order it. Only if they say yes, call placeSupplierOrder.`
            : quote.lines.length
              ? "Then offer to restock: this alone is under the wholesaler's minimum, so ask what else to order with it."
              : "Then say the wholesaler can't supply it now."
        } ${wrongCount}`,
      };
    } catch (error) {
      console.warn("[munshi] shortage quote failed:", error instanceof Error ? error.message : error);
      return { ...told, hint: `${say} Then ask whether to get a quote from ${supplier.name} to restock it. ${wrongCount}` };
    }
  }

  /** updateStock's work: moves the stock, unless more would leave than there is. */
  async function moveGoods(productName: string, change: number, reason: "purchase" | "sale" | "wastage" | "correction") {
    const matches = rankProducts(productName, await store.listProducts());
    const [match] = matches;
    if (!match) {
      // Live, a new shop's "20 packet Maggi aaye" ended at "is its name something else?": nothing could add it.
      return {
        status: "product_not_found",
        productName,
        hint: "No product by this name. If it's new to the shop, call addProduct with its unit and this quantity as its stock (that records it, don't also call updateStock). If they may mean another product, ask which.",
      };
    }
    // Two products that both fit ("Rice" and "Sona Masoori Rice" for "akki"): ask, don't pick.
    if (tooClose(matches)) return { status: "ambiguous_product", candidates: matches.slice(0, 3).map((m) => m.item.name), hint: "Ask the owner which product." };
    if (change > 0) stockRaised = true;
    else {
      await openingStock(); // read before it changes, for the sale's money
      const refused = -change > match.item.stockQty ? notEnough({ ...match.item }, -change) : null;
      if (refused) return refused;
    }
    const product = await store.moveStock({ productId: match.item.id, delta: change, reason });
    return { status: "updated", product: product.name, stock: `${product.stockQty} ${product.unit}` };
  }

  /** Before the money of a sale is saved: the refusal when its goods aren't there, else null. */
  async function saleRefused(messages: ModelMessage[]) {
    const products = await openingStock();
    await stockCheck; // the same sale's updateStock, when both were called together
    if (stockRaised) return null;
    if (short) return { status: "not_saved", product: short.name, hint: "Not saved: there isn't enough stock for this sale. Reply from the not_enough_stock result." };
    const over = quantitiesInWords(lastOwnerText(messages), products).find((g) => g.quantity > g.product.stockQty);
    return over ? notEnough(over.product, over.quantity) : null;
  }

  return {
    findCustomer: tool({
      description: "Look up customers by a spoken or typed name, including nicknames and names in Indian scripts.",
      inputSchema: z.object({ name: z.string().min(1) }),
      execute: async ({ name }) => {
        const matches = rankByName(name, await store.listCustomers()).slice(0, 5);
        return { matches: matches.map((m) => ({ id: m.item.id, name: m.item.name, phone: m.item.phone, score: Number(m.score.toFixed(2)) })) };
      },
    }),

    listCustomers: tool({
      description:
        "List every customer in the khata, with their phone number and what they owe, including those who owe nothing. Use for 'sab customers ki list do', 'ella customers list kodu' or 'how many customers do I have?'. For only the people who owe money, use getBalances.",
      inputSchema: z.object({}),
      execute: async () => {
        const SHOWN = 60;
        const [customers, balances] = await Promise.all([store.listCustomers(), store.balances()]);
        if (customers.length === 0) return { status: "no_customers", hint: "No customers yet. Tell the owner to say a name to add one." };
        const owed = new Map(balances.map((b) => [b.customerId, b.outstandingPaise]));
        const rows = [...customers].sort((a, b) => a.name.localeCompare(b.name));
        return {
          status: "customers",
          count: rows.length,
          customers: rows.slice(0, SHOWN).map((c) => {
            const { nowOwes, ...advance } = dues(owed.get(c.id) ?? 0);
            return { name: c.name, phone: c.phone, owes: nowOwes, ...advance };
          }),
          ...(rows.length > SHOWN ? { moreNotShown: rows.length - SHOWN } : {}),
        };
      },
    }),

    addCustomer: tool({
      description: "Add a new customer to the khata. Only call this after the owner confirms the person is new.",
      inputSchema: z.object({
        name: z.string().min(1).max(120),
        phone: Phone.optional(),
        language: Language.optional(),
      }),
      execute: async (input) => {
        const customer = await store.addCustomer(input);
        await store.audit("customer_added", { customerId: customer.id, name: customer.name });
        return { status: "added", customer: { id: customer.id, name: customer.name } };
      },
    }),

    updateCustomer: tool({
      description:
        "Change an existing customer's details: add or correct their mobile number, or fix the spelling of their name. Use when the owner gives a number for someone already in the khata, e.g. before sending a payment link.",
      inputSchema: z.object({
        customerName: z.string().describe("The customer as the khata knows them now"),
        phone: Phone.optional(),
        newName: z.string().min(1).max(120).optional().describe("Only if the owner wants the name itself changed"),
      }),
      execute: async ({ customerName, phone, newName }) => {
        if (!phone && !newName) return { status: "nothing_to_change", hint: "Ask the owner what to change: the mobile number or the name." };
        const r = await resolveCustomer(store, customerName);
        if (!r.ok) return r.result;
        const before = { ...r.customer };
        const name = newName?.trim();
        const renamed = Boolean(name) && name !== before.name;
        // The old name stays an alias, so "Ramesh" still finds "Ramesh Kumar" after a rename.
        const aliases = renamed && !before.aliases.includes(before.name) ? [...before.aliases, before.name] : undefined;
        const customer = await store.updateCustomer(before.id, {
          ...(phone ? { phone: phone.replace(/\s+/g, "") } : {}),
          ...(renamed ? { name, aliases } : {}),
        });
        await store.audit("customer_updated", {
          customerId: customer.id,
          ...(phone ? { phoneChanged: before.phone !== customer.phone } : {}),
          ...(renamed ? { from: before.name, to: customer.name } : {}),
        });
        return {
          status: "updated",
          customer: customer.name,
          ...(renamed ? { previousName: before.name } : {}),
          phone: customer.phone,
          ...(phone && before.phone && before.phone !== customer.phone ? { previousPhone: before.phone } : {}),
        };
      },
    }),

    customerHistory: tool({
      description:
        "A customer's khata over the last few days: each udhaar with what they took (when it was noted) and each payment, with totals. Use for 'Ramesh ne pichhle mahine kya liya?', 'Fatima ne is hafte kitna diya?' or 'when did Suresh last pay?'.",
      inputSchema: z.object({
        customerName: z.string(),
        month: z
          .enum(["this_month", "last_month"])
          .optional()
          .describe("A calendar month: last_month for 'pichhle mahine', 'kaleda tingalu' or 'last month'; this_month for 'is mahine'. Leave out otherwise"),
        days: z.number().int().min(1).max(366).default(30).describe("Without month, how far back to look: 7 for a week, 30 for the last 30 days, 365 for a year"),
      }),
      execute: async ({ customerName, month, days }) => {
        const r = await resolveCustomer(store, customerName);
        if (!r.ok) return r.result;
        const LIMIT = 200;
        const SHOWN = 25;
        const recent = await store.recentEntries(LIMIT, r.customer.id);
        const since = Date.now() - days * 86_400_000;
        // "Pichhle mahine" is the calendar month: live on 22 Dec, 30 days back answered it with December's entries.
        const window = month ? chartWindow(month) : null;
        const entries = recent.filter((e) => {
          if (!window) return Date.parse(e.createdAt) >= since;
          const day = indianDay(e.createdAt);
          return day >= window.from && day <= window.to;
        });
        const total = (kind: string) => entries.filter((e) => e.kind === kind).reduce((sum, e) => sum + e.amountPaise, 0);
        const [balance] = await store.balances(r.customer.id);
        return {
          status: "history",
          customer: r.customer.name,
          ...(window ? { period: window.label } : { days }),
          tookOnCredit: formatINR(total("credit_given")),
          paid: formatINR(total("payment_received")),
          ...dues(balance?.outstandingPaise ?? 0),
          // Newest first, as the owner would read their khata back.
          entries: entries.slice(0, SHOWN).map((e) => ({
            date: indianDate(e.createdAt),
            type: LEDGER_LABELS[e.kind] ?? e.kind,
            amount: formatINR(e.amountPaise),
            ...(e.note ? { note: e.note } : {}),
          })),
          ...(entries.length > SHOWN ? { olderEntriesNotShown: entries.length - SHOWN } : {}),
          // Every entry read was after the window's start, so there may be more before them.
          ...(recent.length === LIMIT && (window ? indianDay(recent.at(-1)!.createdAt) >= window.from : entries.length === LIMIT) ? { mayHaveMore: true } : {}),
          ...(entries.length === 0 ? { hint: `Nothing in the khata for ${r.customer.name} ${window ? `from ${window.label}` : `in the last ${days} days`}.` } : {}),
        };
      },
    }),

    recordCredit: tool({
      description: "Record udhaar: the customer took goods now and will pay later. Increases what they owe.",
      inputSchema: z.object({
        customerName: z.string(),
        amount: Rupees,
        note: z.string().max(200).optional().describe("What they took, e.g. 'rice and dal'"),
        confirmedNew: ConfirmedNew,
      }),
      execute: async ({ customerName, amount, note, confirmedNew }, { messages }) => {
        const r = await resolveCustomer(store, customerName);
        if (!r.ok) return r.result;
        const refused = await saleRefused(messages);
        if (refused) return refused;
        if (!(confirmedNew && repeatConfirmed(messages, r.customer.name, formatINR(rupeesToPaise(amount))))) {
          const twin = await recentTwin(store, r.customer, "credit_given", rupeesToPaise(amount));
          if (twin) return twin;
        }
        const entry = await store.addLedgerEntry({ kind: "credit_given", amountPaise: rupeesToPaise(amount), customerId: r.customer.id, note });
        saleSaved = true;
        const [balance] = await store.balances(r.customer.id);
        return {
          status: "recorded",
          entryId: entry.id,
          customer: r.customer.name,
          amount: formatINR(entry.amountPaise),
          ...dues(balance?.outstandingPaise ?? entry.amountPaise),
        };
      },
    }),

    recordPayment: tool({
      description: "Record that a customer paid back some or all of their udhaar (cash or UPI received in person).",
      inputSchema: z.object({ customerName: z.string(), amount: Rupees, method: z.enum(["cash", "upi", "other"]).default("cash"), confirmedNew: ConfirmedNew }),
      execute: async ({ customerName, amount, method, confirmedNew }, { messages }) => {
        const r = await resolveCustomer(store, customerName);
        if (!r.ok) return r.result;
        if (!(confirmedNew && repeatConfirmed(messages, r.customer.name, formatINR(rupeesToPaise(amount))))) {
          const twin = await recentTwin(store, r.customer, "payment_received", rupeesToPaise(amount));
          if (twin) return twin;
        }
        const entry = await store.addLedgerEntry({ kind: "payment_received", amountPaise: rupeesToPaise(amount), customerId: r.customer.id, note: method });
        const [balance] = await store.balances(r.customer.id);
        return { status: "recorded", entryId: entry.id, customer: r.customer.name, amount: formatINR(entry.amountPaise), ...dues(balance?.outstandingPaise ?? 0) };
      },
    }),

    correctEntry: tool({
      description:
        "Fix an entry the owner says was wrong: change its amount ('bijli ka bill 800 nahi 600 tha', 'Ramesh ka 450 galat likha, 400 tha') or remove it ('last wala hata do', rightAmount 0). Finds the latest matching entry of the last 7 days. Never record a new entry to fix a wrong one.",
      inputSchema: z.object({
        kind: z.enum(["udhaar", "payment", "sale", "expense", "supplier_payment"]).describe("payment: money from a customer; supplier_payment: money the owner gave a supplier"),
        customerName: z.string().optional().describe("For udhaar and payments"),
        supplierName: z.string().optional().describe("For supplier_payment"),
        wrongAmount: Rupees.optional().describe("The amount as it was recorded, if the owner said it"),
        rightAmount: z.number().min(0).max(10_00_000).describe("The correct amount in rupees; 0 removes the entry"),
      }),
      execute: async ({ kind, customerName, supplierName, wrongAmount, rightAmount }) => {
        const ledgerKind = CORRECTABLE[kind];
        let customer: Customer | undefined;
        let paid: PaidSupplier | undefined;
        if (kind === "supplier_payment") {
          const r = await resolvePaidSupplier(store, supplierName ?? customerName, supplier?.name);
          if (!r.ok) return r.result;
          paid = r.supplier;
        }
        if (kind === "udhaar" || kind === "payment") {
          if (!customerName) return { status: "need_customer", hint: "Ask the owner whose entry it was." };
          const r = await resolveCustomer(store, customerName);
          if (!r.ok) return r.result;
          customer = r.customer;
        }
        const since = Date.now() - 7 * 86_400_000;
        const wrongPaise = wrongAmount === undefined ? undefined : rupeesToPaise(wrongAmount);
        const matching = (await store.recentEntries(200, customer?.id)).filter(
          (e) => e.kind === ledgerKind && Date.parse(e.createdAt) >= since && (wrongPaise === undefined || e.amountPaise === wrongPaise) && (!paid || (paid.id !== null && e.supplierId === paid.id)),
        );
        // What the owner told Munshi they paid comes before what Munshi paid through Cashfree.
        const entry = (paid && matching.find((e) => e.source !== "webhook")) ?? matching[0];
        const what = paid ? `Payment to ${paid.name}` : `${kind === "udhaar" ? "Udhaar" : kind[0]!.toUpperCase() + kind.slice(1)}${customer ? ` ${customer.name}` : ""}`;
        if (!entry) {
          return {
            status: "entry_not_found",
            entry: what,
            hint: "No such entry in the last 7 days: nothing was changed. Tell the owner, and ask which entry they mean.",
          };
        }
        // Money Cashfree reported, or Munshi paid out, is what the bank says: not the owner's to rewrite.
        if (entry.source === "webhook" || entry.source === "system") {
          return { status: "not_editable", entry: what, hint: "This entry came from Cashfree (an online payment or payout) and can't be changed. Nothing was changed." };
        }
        const rightPaise = rupeesToPaise(rightAmount);
        if (rightPaise === entry.amountPaise) return { status: "unchanged", entry: what, amount: formatINR(rightPaise), hint: "It already says this amount: nothing was changed." };

        const was = formatINR(entry.amountPaise); // read before the change
        await store.correctLedgerEntry(entry.id, rightPaise > 0 ? rightPaise : null);
        const balance = customer ? (await store.balances(customer.id))[0] : undefined;
        const account = paid ? await store.supplierAccount(paid.name) : null;
        return {
          status: rightPaise > 0 ? "corrected" : "removed",
          entry: what,
          was,
          ...(rightPaise > 0 ? { now: formatINR(rightPaise) } : {}),
          recordedOn: indianDate(entry.createdAt),
          ...(balance ? dues(balance.outstandingPaise) : {}),
          ...(account ? { shopOwes: formatINR(owedIn(account)) } : {}),
        };
      },
    }),

    recordSale: tool({
      description: "Record a cash or UPI sale that was paid in full (no credit), or a shop expense.",
      inputSchema: z.object({ kind: z.enum(["sale", "expense"]), amount: Rupees, note: z.string().max(200).optional() }),
      execute: async ({ kind, amount, note }, { messages }) => {
        const refused = kind === "sale" ? await saleRefused(messages) : null;
        if (refused) return refused;
        const entry = await store.addLedgerEntry({ kind, amountPaise: rupeesToPaise(amount), note });
        if (kind === "sale") saleSaved = true;
        return { status: "recorded", entryId: entry.id, kind, amount: formatINR(entry.amountPaise) };
      },
    }),

    getBalances: tool({
      description: "Show which customers owe the shop money. Pass a name for one customer, or omit it for everyone with dues. Not what the shop owes a supplier: that is supplierDues.",
      inputSchema: z.object({ customerName: z.string().optional() }),
      execute: async ({ customerName }) => {
        let customerId: string | undefined;
        if (customerName) {
          const r = await resolveCustomer(store, customerName);
          if (!r.ok) return r.result;
          customerId = r.customer.id;
        }
        const rows = (await store.balances(customerId)).filter((b) => customerId || b.outstandingPaise > 0);
        const total = rows.reduce((sum, b) => sum + Math.max(0, b.outstandingPaise), 0);
        return {
          total: formatINR(total),
          customers: rows
            .sort((a, b) => b.outstandingPaise - a.outstandingPaise)
            .map((b) => {
              const { nowOwes, ...advance } = dues(b.outstandingPaise);
              return { name: b.name, owes: nowOwes, ...advance, lastCreditAt: b.lastCreditAt, lastPaymentAt: b.lastPaymentAt };
            }),
        };
      },
    }),

    getStock: tool({
      description: "Check stock levels. Pass a product name, or set lowOnly to list items at or below their reorder level.",
      inputSchema: z.object({ productName: z.string().optional(), lowOnly: z.boolean().default(false) }),
      execute: async ({ productName, lowOnly }) => {
        let products = await store.listProducts();
        if (productName) products = rankProducts(productName, products).map((m) => m.item).slice(0, 3);
        if (lowOnly) products = products.filter((p) => p.reorderLevel !== null && p.stockQty <= p.reorderLevel);
        return {
          products: products.map((p) => ({
            name: p.name,
            stock: `${p.stockQty} ${p.unit}`,
            reorderAt: p.reorderLevel === null ? null : `${p.reorderLevel} ${p.unit}${p.alertIsDefault ? " (Munshi's default)" : ""}`,
            low: p.reorderLevel !== null && p.stockQty <= p.reorderLevel,
            // The product's GST tag, when it has one ("not tagged" otherwise: setProductGst sets it).
            gst: p.hsn ? { hsn: p.hsn, rate: p.gstRate == null ? "not chosen yet" : `${p.gstRate}%` } : "not tagged",
          })),
        };
      },
    }),

    updateStock: tool({
      description: "Add or remove stock: positive when goods arrive, negative when sold, spoiled or corrected. Selling more than there is returns not_enough_stock with a quote to restock, and saves nothing.",
      inputSchema: z.object({
        productName: z.string(),
        change: z.number().refine((n) => n !== 0, "Change cannot be zero").describe("e.g. 20 for 20 packets received, -2 for 2 sold"),
        reason: z.enum(["purchase", "sale", "wastage", "correction"]),
      }),
      execute: ({ productName, change, reason }) => {
        const moved = moveGoods(productName, change, reason);
        stockCheck = Promise.allSettled([stockCheck, moved]);
        return moved;
      },
    }),

    addProduct: tool({
      description:
        "Add a product the shop doesn't have in Munshi yet ('Maggi naya product hai', or 20 packets of something updateStock didn't find). Give its unit and, if the owner said, how much is in stock now.",
      inputSchema: z.object({
        name: z.string().min(1).max(80).describe("The product's name as the owner says it, e.g. Maggi or Toor dal"),
        unit: z.string().min(1).max(12).describe("kg, g, ltr, ml, pkt, pcs, box, bag, dozen..."),
        stock: z.number().min(0).max(1_000_000).optional().describe("How much is in stock now, if the owner said"),
      }),
      execute: async ({ name, unit, stock }) => {
        const [match] = rankProducts(name, await store.listProducts(), 0.85);
        if (match) {
          return {
            status: "already_exists",
            product: match.item.name,
            stock: `${match.item.stockQty} ${match.item.unit}`,
            hint: "This product is already in Munshi: nothing was added. For stock that arrived, use updateStock.",
          };
        }
        let product = await store.addProduct({ name: name.trim(), unit: unit.trim() });
        if (stock) product = await store.moveStock({ productId: product.id, delta: stock, reason: "purchase" });
        return { status: "added", product: product.name, stock: `${product.stockQty} ${product.unit}` };
      },
    }),

    setReorderLevel: tool({
      description:
        "Set the stock level at which a product counts as running low, e.g. 'Rice 10 kg pe alert karna' is 10. Every product already has Munshi's default by its unit (10 kg, 5 ltr, 10 packets, 2 boxes) until the owner sets one; 0 means only when it runs out. Selling down to it makes Munshi ask about restocking on its own; low products show in getStock and are what askSupplierQuote restocks.",
      inputSchema: z.object({ productName: z.string(), level: z.number().min(0).describe("In the product's own unit; 0 means alert only when it runs out") }),
      execute: async ({ productName, level }) => {
        const matches = rankProducts(productName, await store.listProducts());
        const [match] = matches;
        if (!match) return { status: "product_not_found", productName };
        if (tooClose(matches)) return { status: "ambiguous_product", candidates: matches.slice(0, 3).map((m) => m.item.name), hint: "Ask the owner which product." };
        const product = await store.setReorderLevel(match.item.id, level);
        return {
          status: "alert_set",
          product: product.name,
          alertAt: product.reorderLevel === null ? null : `${product.reorderLevel} ${product.unit}`,
          stock: `${product.stockQty} ${product.unit}`,
          low: product.reorderLevel !== null && product.stockQty <= product.reorderLevel,
        };
      },
    }),

    setProductGst: tool({
      description:
        "Tag a product with its HSN code and GST rate, the base for GST bills. Take the HSN code from lookupGst's entries or the supplier's bill. The rate always comes from the official entries for that code, never from you: if they allow more than one (often loose vs pre-packaged and labelled), the tool lists them; ask the owner which fits and call again with gstRate.",
      inputSchema: z.object({
        productName: z.string(),
        hsn: z.string().regex(HSN_CODE, "4, 6 or 8 digits").describe("HSN code, e.g. 1902 or 0713 10 00"),
        gstRate: z.number().min(0).max(40).optional().describe("Only after the owner chose between the official rates the tool listed"),
      }),
      execute: async ({ productName, hsn, gstRate }) => {
        if (!knowledge) return { status: "no_knowledge", hint: "Tell the owner GST lookups aren't set up in Munshi yet." };
        const matches = rankProducts(productName, await store.listProducts());
        const [match] = matches;
        if (!match) return { status: "product_not_found", productName };
        if (tooClose(matches)) return { status: "ambiguous_product", candidates: matches.slice(0, 3).map((m) => m.item.name), hint: "Ask the owner which product." };

        let code = hsn.replace(/\s/g, "");
        let entries: GstPassage[];
        try {
          entries = await knowledge.searchGst(`${code} ${match.item.name}`, 10);
        } catch (error) {
          console.error("[munshi] GST lookup failed:", error instanceof Error ? error.message : error);
          return { status: "knowledge_unavailable", hint: "The GST lookup didn't answer. Tell the owner to try again in a minute." };
        }
        const covering = entries.filter((entry) => coversHsn(entry, code));
        const rates = officialRates(covering);
        const options = rates.map((r) => ({ gst: `${r.rate}%`, gstRate: r.rate, item: r.item, citation: r.citation }));
        if (rates.length === 0) {
          return { status: "not_found", hsn: code, hint: "No official entry has this HSN code. Check it with lookupGst or the supplier's bill. Nothing was saved." };
        }
        code = officialHsn(covering, code); // no sub-code finer than the notification lists
        const chosen = gstRate === undefined ? (rates.length === 1 ? rates[0] : undefined) : rates.find((r) => Math.abs(r.rate - gstRate) < 0.001);
        if (gstRate !== undefined && !chosen) {
          return { status: "rate_not_official", product: match.item.name, hsn: code, options, hint: "That rate isn't an official rate for this code. Nothing was saved. Use one of these." };
        }
        if (!chosen) {
          return {
            status: "choose_rate",
            product: match.item.name,
            hsn: code,
            options,
            hint: "The official rate depends on the goods. Nothing was saved yet. Ask the owner which description fits (often loose or pre-packaged and labelled), then call again with that gstRate.",
          };
        }
        const product = await store.setProductGst(match.item.id, { hsn: code, gstRate: chosen.rate, citation: chosen.citation });
        return { status: "tagged", product: product.name, hsn: code, gst: `${chosen.rate}%`, citation: chosen.citation };
      },
    }),

    tagAllProducts: tool({
      description:
        "Tag every product that has no HSN code yet, in one go ('baaki sab ka HSN laga do', 'saare products ka GST tag karo'). Call it with no products first: it lists the untagged ones. Then call it again with each of them: its usual HSN code and a generic English description of the goods (as for lookupGst: Parle-G is 'biscuits', toor dal is 'pulses, split'). A product is tagged only when the official entries found for that description carry that code, and the rate always comes from those entries. Where loose and packed goods differ, it tags nothing and lists the options to ask the owner about.",
      inputSchema: z.object({
        products: z
          .array(
            z.object({
              productName: z.string(),
              hsn: z.string().regex(HSN_CODE, "4, 6 or 8 digits").describe("The product's usual HSN code, e.g. 1701"),
              goods: z.string().min(2).max(200).describe("Generic English description of the goods"),
            }),
          )
          .max(25)
          .default([]),
      }),
      execute: async ({ products: asked }) => {
        const all = await store.listProducts();
        // Live, a bill left Parle-G, sugar and toor dal with a code and no rate, and nothing could finish them.
        const untagged = all.filter((p) => !p.hsn || p.gstRate == null);
        if (all.length === 0) {
          // Live, a new shop with no products was told "every product is tagged".
          return { status: "no_products", hint: "Tell the owner Munshi has no products for this shop yet, so there is nothing to tag. They can add one: 'Maggi naya product hai, 20 packet'." };
        }
        if (!knowledge) return { status: "no_knowledge", hint: "Tell the owner GST lookups aren't set up in Munshi yet." };
        if (asked.length === 0) {
          if (untagged.length === 0) return { status: "all_tagged", hint: "Tell the owner every product already has its HSN code and GST rate." };
          return {
            status: "untagged_products",
            products: untagged.map((p) => p.name),
            ...(untagged.some((p) => p.hsn) ? { codeButNoRate: untagged.filter((p) => p.hsn).map((p) => ({ product: p.name, hsn: p.hsn })) } : {}),
            hint: "Nothing is tagged yet. Call tagAllProducts again with every one of these: its usual HSN code (for codeButNoRate, the code it already has) and a generic English description of the goods.",
          };
        }

        const outcomes: BulkTagOutcome[] = [];
        for (let i = 0; i < asked.length; i += 4) {
          outcomes.push(...(await Promise.all(asked.slice(i, i + 4).map((item) => tagOneProduct(store, knowledge, all, item)))));
        }
        const of = <K extends BulkTagOutcome["kind"]>(kind: K) => outcomes.filter((o): o is Extract<BulkTagOutcome, { kind: K }> => o.kind === kind);
        const tagged = of("tagged").map(({ kind: _, ...o }) => o);
        const chooseRate = of("choose_rate").map(({ kind: _, ...o }) => o);
        const unconfirmed = of("unconfirmed").map(({ kind: _, ...o }) => o);
        const handled = new Set(outcomes.flatMap((o) => ("product" in o ? [o.product] : [])));
        const left = untagged.map((p) => p.name).filter((name) => !handled.has(name));
        if (of("unavailable").length === outcomes.length) {
          return { status: "knowledge_unavailable", hint: "The GST lookup didn't answer. Tell the owner to try again in a minute. Nothing was saved." };
        }
        return {
          status: tagged.length ? "tagged" : "nothing_tagged",
          tagged,
          chooseRate,
          unconfirmed,
          alreadyTagged: of("already_tagged").map((o) => o.product),
          notFound: of("not_found").map((o) => o.productName),
          lookupFailed: of("unavailable").map((o) => o.product),
          notInYourList: left,
          hint: [
            "Tell the owner briefly what was tagged (the receipt under your reply lists each one; say only the products in tagged were tagged).",
            chooseRate.length ? "For each product in chooseRate, ask which description fits (usually loose or pre-packaged and labelled); on the answer, call setProductGst with its hsn and the chosen gstRate." : "",
            unconfirmed.length
              ? "For each product in unconfirmed, the best official entry for that description has another code: nothing was saved. officialFor lists what the entries say; if the first one is that product, call tagAllProducts again with its code, otherwise tell the owner you weren't sure of it."
              : "",
            left.length ? "notInYourList are still untagged: call tagAllProducts again for them." : "",
            of("unavailable").length ? "For lookupFailed the GST lookup didn't answer: tell the owner to ask again in a minute." : "",
          ]
            .filter(Boolean)
            .join(" "),
        };
      },
    }),

    sendPaymentLink: tool({
      description:
        "Send a customer a UPI payment link (via Cashfree) to collect their udhaar. Moves real money, so the owner must approve it first. Omit amount to request the full outstanding balance.",
      inputSchema: z.object({ customerName: z.string(), amount: Rupees.optional() }),
      execute: async ({ customerName, amount }) => {
        const r = await resolveCustomer(store, customerName);
        if (!r.ok) return r.result;
        // What's due comes first: live, the owner was asked for the number of a customer who owed nothing.
        const due = await amountDue(store, r.customer, amount);
        if (!due.ok) return due.result;
        if (!r.customer.phone) {
          return {
            status: "missing_phone",
            customer: r.customer.name,
            hint: "Ask the owner for the customer's mobile number, save it with updateCustomer, then send the link.",
          };
        }

        let link;
        try {
          link = await store.createPaymentLink({ customer: r.customer, amountPaise: due.amountPaise, purpose: `Udhaar payment to ${shopName}` });
        } catch (error) {
          // Cashfree down or slow: say so, rather than a run that errors with nothing for the owner.
          console.error("[munshi] payment link failed:", error instanceof Error ? error.message : error);
          return {
            status: "link_failed",
            customer: r.customer.name,
            hint: "The payment link was NOT created (the payment service didn't respond). Tell the owner it wasn't sent and to try again in a few minutes.",
          };
        }
        await store.audit("payment_link_sent", { customerId: r.customer.id, linkId: link.id, amountPaise: due.amountPaise });
        return {
          status: "sent",
          customer: r.customer.name,
          amount: formatINR(due.amountPaise),
          url: link.url,
          expiresAt: link.expiresAt,
          customerNotified: link.customerNotified,
        };
      },
    }),

    showPaymentQr: tool({
      description:
        "Show a UPI QR for a customer who is in the shop right now, for their udhaar. The owner shows it on their phone and the customer scans it; the payment is matched to this customer's khata. Omit amount for the full outstanding balance. For a customer who isn't in the shop, use sendPaymentLink.",
      inputSchema: z.object({ customerName: z.string(), amount: Rupees.optional() }),
      execute: async ({ customerName, amount }) => {
        const r = await resolveCustomer(store, customerName);
        if (!r.ok) return r.result;
        const due = await amountDue(store, r.customer, amount);
        if (!due.ok) return due.result;

        try {
          const qr = await store.createPaymentQr({ customer: r.customer, amountPaise: due.amountPaise, purpose: `Udhaar payment to ${shopName}` });
          await store.audit("payment_qr_shown", { customerId: r.customer.id, qrId: qr.id, amountPaise: due.amountPaise });
          // Minutes, not a timestamp: the model read the UTC time out loud as if it were IST.
          const validForMinutes = Math.max(0, Math.round((Date.parse(qr.expiresAt) - Date.now()) / 60_000));
          return { status: "qr_ready", qrId: qr.id, customer: r.customer.name, amount: formatINR(due.amountPaise), validForMinutes };
        } catch {
          return { status: "qr_unavailable", customer: r.customer.name, hint: "The QR couldn't be created. Offer a payment link instead." };
        }
      },
    }),

    remember: tool({
      description:
        "Save a lasting fact the owner tells you: about a customer (pass customerName), like who they are or how they pay, or about the shop and how the owner likes things (omit customerName). Not for udhaar, payments or stock: those have their own tools.",
      inputSchema: z.object({
        fact: z
          .string()
          .min(3)
          .max(300)
          .describe(
            "The fact as one full English sentence about the owner in the third person, keeping every name and relation they said: 'Ramesh mere padosi Lakshmi ke pati hain' becomes \"Ramesh is the husband of Lakshmi, the owner's neighbour\". Never drop a word like neighbour: it changes who someone is.",
          ),
        customerName: z.string().optional(),
      }),
      execute: async ({ fact, customerName }) => {
        let customer: Customer | undefined;
        if (customerName) {
          const r = await resolveCustomer(store, customerName);
          if (!r.ok) return r.result;
          customer = r.customer;
        }
        // Saying the same thing twice shouldn't store it twice.
        const known = await store.memories(customer?.id ?? null);
        if (known.some((m) => m.fact.trim().toLowerCase() === fact.trim().toLowerCase())) return { status: "already_known", about: customer?.name ?? "the shop", fact };
        await store.remember({ fact: fact.trim(), customerId: customer?.id });
        return { status: "remembered", about: customer?.name ?? "the shop", fact: fact.trim() };
      },
    }),

    recall: tool({
      description:
        "What the owner asked you to remember about a customer (pass customerName) or about the shop (omit it). Each fact has an id, used only to forget it.",
      inputSchema: z.object({ customerName: z.string().optional() }),
      execute: async ({ customerName }) => {
        let customer: Customer | undefined;
        if (customerName) {
          const r = await resolveCustomer(store, customerName);
          if (!r.ok) return r.result;
          customer = r.customer;
        }
        const facts = await store.memories(customer?.id ?? null);
        return { status: "facts", about: customer?.name ?? "the shop", facts: facts.map((m) => ({ id: m.id, fact: m.fact })) };
      },
    }),

    forget: tool({
      description: "Forget one remembered fact, by the id that recall returned. Use when the owner says something is no longer true.",
      inputSchema: z.object({ memoryId: z.string() }),
      execute: async ({ memoryId }) => ((await store.forget(memoryId)) ? { status: "forgotten" } : { status: "not_found" }),
    }),

    paymentHabits: tool({
      description:
        "How a customer usually pays, worked out from their real payments: usual weekday, days between payments, average amount. Use for questions like 'Fatima kab deti hai?'. Never guess habits without it.",
      inputSchema: z.object({ customerName: z.string() }),
      execute: async ({ customerName }) => {
        const r = await resolveCustomer(store, customerName);
        if (!r.ok) return r.result;
        const habits = paymentHabits(await store.recentEntries(200, r.customer.id));
        return habits.enough
          ? { status: "habits", customer: r.customer.name, ...habits }
          : { status: "not_enough_history", customer: r.customer.name, payments: habits.payments, hint: "Say there aren't enough payments yet to see a pattern." };
      },
    }),

    askSupplierQuote: tool({
      description:
        "Ask the wholesaler's agent for a price quote to restock. Omit items to quote everything below its reorder level. The wholesaler prices it; never state a price it didn't give.",
      inputSchema: z.object({
        items: z
          .array(z.object({ productName: z.string().min(1), quantity: z.number().positive().describe("In the product's own unit, e.g. kg or packets"), unit: z.string().max(20).optional().describe("The unit the owner said, e.g. kg") }))
          .optional()
          .describe("What the owner wants to order. Omit to restock everything that is running low."),
      }),
      execute: async ({ items }, { messages }) => {
        if (!supplier) return NO_SUPPLIER;
        const products = await store.listProducts();
        let wanted: QuoteRequestItem[];
        if (items?.length) {
          wanted = items.map(({ productName, quantity, unit: modelUnit }) => {
            const unit = unitSaid(lastOwnerText(messages), quantity) ?? modelUnit;
            // Closer than usual: at 0.6, "urad dal" is the shop's Toor dal, and that is what would come.
            const [match] = rankProducts(productName, products, 0.75);
            return match ? askFor(match.item, quantity) : { name: productName, quantity, ...(unit ? { unit } : {}) };
          });
        } else {
          // Top up what's low to twice its reorder level, so it isn't low again next week.
          wanted = restockItems(products);
          if (wanted.length === 0) return { status: "nothing_low", hint: "Nothing is below its reorder level. Ask the owner what to order." };
        }
        try {
          const quote = await supplier.quote(wanted, shopName);
          return {
            status: quote.quoteId ? "quoted" : "nothing_quoted",
            supplier: quote.supplier,
            lines: quote.lines.map((l) => ({ item: l.item, quantity: `${l.quantity} ${l.unit}`, amount: l.amount, ...(l.note ? { note: l.note } : {}) })),
            unavailable: quote.unavailable,
            total: quote.total,
            discount: quote.discount,
            deliverySlot: quote.deliverySlot,
            payment: quote.payment,
            ...(quote.meetsMinimum ? {} : { belowMinimum: `${quote.supplier} takes orders from ${quote.minimumOrder}` }),
            quoteId: quote.quoteId,
            hint: quote.meetsMinimum ? "Tell the owner the items, total and delivery, and ask whether to order. Only if they say yes, call placeSupplierOrder." : belowMinimumHint(quote),
          };
        } catch (error) {
          return supplierDown(supplier.name, error);
        }
      },
    }),

    planRestock: tool({
      description:
        'Plan stock for a goal ("weekend aa raha hai, stock tayyar karo", "agle hafte ke liye maal mangwa lo"): works out from the last week\'s sales what each product needs for the coming days, and gets the wholesaler\'s quote for it. Pass the days to cover: a weekend is 3, a week 7.',
      inputSchema: z.object({ days: z.number().int().min(1).max(30).describe("Days the stock should last: weekend 3, a week 7, festival week 7-10") }),
      execute: async ({ days }) => {
        if (!supplier) return NO_SUPPLIER;
        if (!store.soldSince) return { status: "no_sales_data", hint: "Use askSupplierQuote for what is low." };
        const products = await store.listProducts();
        const sold = await store.soldSince(new Date(Date.now() - 7 * 24 * 60 * 60_000));
        const plan = planStock(products, sold, days);
        if (plan.length === 0) return { status: "nothing_needed", days, hint: "Everything will last these days on last week's sales. Tell the owner so." };
        const why = plan.map((l) => ({ item: l.product.name, order: `${l.order} ${l.product.unit}`, why: l.why }));
        try {
          const quote = await supplier.quote(planItems(plan), shopName);
          return {
            status: quote.quoteId ? "quoted" : "nothing_quoted",
            days,
            plan: why,
            supplier: quote.supplier,
            lines: quote.lines.map((l) => ({ item: l.item, quantity: `${l.quantity} ${l.unit}`, amount: l.amount, ...(l.note ? { note: l.note } : {}) })),
            unavailable: quote.unavailable,
            total: quote.total,
            discount: quote.discount,
            deliverySlot: quote.deliverySlot,
            ...(quote.meetsMinimum ? {} : { belowMinimum: `${quote.supplier} takes orders from ${quote.minimumOrder}` }),
            quoteId: quote.quoteId,
            hint: "Give the owner the plan item by item with its reason (short), then the wholesaler's total and delivery, and what it can't supply. Ask once whether to order. Only if they say yes, call placeSupplierOrder.",
          };
        } catch (error) {
          return { ...supplierDown(supplier.name, error), plan: why };
        }
      },
    }),

    askWholesaler: tool({
      description:
        "Ask the wholesaler's order desk something in words, for the owner: whether they have an item, a substitute for something out of stock, what to add to reach their minimum order. Where the shop's own order is (\"kab aayega?\") is supplierOrderStatus, not this. Pass the names of goods in English letters (poha, not ಪೋಹಾ). Pass the owner's question as it would be put to the wholesaler, in the owner's language. For a plain quote of items, use askSupplierQuote.",
      inputSchema: z.object({ question: z.string().min(2).max(500).describe('e.g. "Basmati rice hai kya?", "Desi ghee ki jagah kya hai?"') }),
      execute: async ({ question }) => {
        if (!supplier) return NO_SUPPLIER;
        if (!supplier.ask) return { status: "not_supported", hint: "This wholesaler only takes quotes and orders: use askSupplierQuote." };
        try {
          const { answer, quote } = await supplier.ask(question, shopName);
          const quoted = quote?.quoteId
            ? {
                lines: quote.lines.map((l) => ({ item: l.item, quantity: `${l.quantity} ${l.unit}`, amount: l.amount })),
                total: quote.total,
                deliverySlot: quote.deliverySlot,
                ...(quote.meetsMinimum ? {} : { belowMinimum: `${quote.supplier} takes orders from ${quote.minimumOrder}` }),
                quoteId: quote.quoteId,
              }
            : {};
          return {
            status: quote?.quoteId ? "quoted" : "answered",
            supplier: supplier.name,
            answer,
            ...quoted,
            hint: quote?.quoteId
              ? quote.meetsMinimum
                ? "Tell the owner what the wholesaler said and its quote, and ask whether to order. Only if they say yes, call placeSupplierOrder."
                : belowMinimumHint(quote)
              : "Tell the owner what the wholesaler said, in your words. Never add a price or date it didn't give.",
          };
        } catch (error) {
          return supplierDown(supplier.name, error);
        }
      },
    }),

    supplierOrderStatus: tool({
      description:
        "Where the shop's own orders with the wholesaler are: what was ordered, when, and whether it is on its way (and when it is due) or delivered. Use it for \"poha kab aayega?\", \"Sharma Traders ka order kahan hai?\", \"mera order aaya kya?\", even when the owner says to ask the wholesaler. Pass the item if the owner names one, in English letters (\"poha\", not \"ಪೋಹಾ\").",
      inputSchema: z.object({
        item: z.string().max(60).optional().describe('An item the owner asked about, e.g. "poha"'),
        pastOrders: z.boolean().optional().describe('True only when the owner asks for earlier orders too ("pichhle orders dikhao"). Never for "kab aayega?" or "order aaya kya?".'),
      }),
      execute: async ({ item, pastOrders }) => {
        if (!store.recentSupplierOrders) return { status: "not_supported", hint: "Say Munshi can't see the shop's orders yet." };
        const orders = (await store.recentSupplierOrders(10)).filter((o) => o.status !== "cancelled");
        if (orders.length === 0) return { status: "no_orders", hint: "Tell the owner there is no order with the wholesaler on record." };
        const holding = (o: (typeof orders)[number]) => o.lines.map((l) => ({ name: l.item, aliases: [] as string[] }));
        const matching = item ? orders.filter((o) => rankProducts(item, holding(o)).length > 0) : [];
        const about = matching.length > 0 ? matching : orders;
        // Live, 22 Dec 2026: "yavag barutte?" (when will it come?) right after an order was answered with
        // that order and two old poha ones. It is about what is still to come, else the newest order.
        const coming = about.filter((o) => o.status !== "delivered" && Date.now() - Date.parse(o.orderedAt) < ORDER_COMING_MS);
        const wantsList = pastOrders || (item && matching.length === 0);
        const chosen = wantsList ? about.slice(0, 3) : coming.length > 0 ? coming.slice(0, 3) : about.slice(0, 1);
        const described = await Promise.all(
          chosen.map(async (o) => {
            const base = {
              orderId: o.orderRef,
              supplier: o.supplier,
              items: o.lines.map((l) => `${l.item} ${l.quantity} ${l.unit}`),
              total: formatINR(o.totalPaise),
              ordered: indianTime(o.orderedAt),
            };
            if (o.status === "delivered") return { ...base, status: "delivered", deliveredAt: o.deliveredAt ? indianTime(o.deliveredAt) : null };
            if (!supplier?.delivery || supplier.name.toLowerCase() !== o.supplier.toLowerCase()) return { ...base, status: "on_the_way", due: o.deliverySlot };
            try {
              const note = await supplier.delivery({ orderId: o.orderRef, quoteId: o.quoteId, orderedAt: o.orderedAt });
              return note.status === "delivered"
                ? { ...base, status: "delivered", deliveredAt: indianTime(note.deliveredAt) }
                : { ...base, status: "on_the_way", due: note.expectedAt ? indianTime(note.expectedAt) : note.deliverySlot };
            } catch {
              return { ...base, status: "on_the_way", due: o.deliverySlot, note: "The wholesaler didn't answer just now; this is the slot it promised." };
            }
          }),
        );
        return {
          status: "found",
          ...(item && matching.length === 0 ? { noOrderFor: item } : {}),
          orders: described,
          hint:
            item && matching.length === 0
              ? `No recent order has ${item}. Say so, and name what the latest orders were. Don't say the wholesaler lacks it.`
              : "Tell the owner where the order is: on its way and due when, or delivered when, with its items. When due or deliveredAt has a clock time, say that time, not just the day. Speak only of the orders in this result, not of others from the chat. Answer only from this; never make up a time.",
        };
      },
    }),

    placeSupplierOrder: tool({
      description:
        "Order the latest quote from the wholesaler, after the owner said yes to it. The app shows the owner a button before this runs, so a result of ordered means they have already pressed it.",
      inputSchema: z.object({}),
      execute: async (_input, { messages }) => {
        if (!supplier) return NO_SUPPLIER;
        // The quote id is a long signed token: taken from the conversation, never retyped by the model.
        const quoteId = latestQuoteId(messages);
        if (!quoteId) return { status: "no_quote", hint: "Get a quote with askSupplierQuote first." };
        if ((readQuote(quoteId)?.expiresAt ?? new Date(0)) < new Date()) return { status: "quote_expired", hint: "The quote has expired. Get a fresh one." };
        let order;
        try {
          order = await supplier.order(quoteId);
        } catch (error) {
          return supplierDown(supplier.name, error);
        }
        const placed = {
          status: "ordered",
          supplier: order.supplier,
          orderId: order.orderId,
          total: order.total,
          deliverySlot: order.deliverySlot,
          payment: order.payment,
        };
        // The wholesaler has the order now. A failure to keep our copy must not read as "not ordered":
        // live, a missing table made a confirmed order look like the wholesaler never answered.
        try {
          await store.saveSupplierOrder({ ...order, quoteId });
        } catch (error) {
          console.error("[munshi] supplier order placed but not saved:", error instanceof Error ? error.message : error);
          return { ...placed, notSaved: true, hint: `The order is placed with ${order.supplier}, but Munshi couldn't keep a copy. Give the owner the order id.` };
        }
        // Live, 22 Dec 2026: the owner had pressed the button and the order was placed, and Munshi asked them
        // three times to press it, then made up a button in the app. Nor did it say the order was unpaid.
        return {
          ...placed,
          approvedByOwner: true,
          paid: false,
          hint: `The owner has already approved this and it is placed: say the order is placed and when it comes. Never ask them to approve it or press a button, now or later. ${order.total} is not paid yet: end with one yes-or-no question, whether to pay ${order.supplier} ${order.total} now. If they say yes, call supplierDues, then paySupplier. ${
            supplier.delivery ? "The goods go into stock by themselves on delivery." : "When the goods arrive, the owner can send a photo of the bill to add them to stock."
          }`,
        };
      },
    }),

    lookupGst: tool({
      description:
        "Look up the GST rate on goods in the official GST rate notifications (rates in force from 22 September 2025), with the notification and serial number to cite. Search with a generic English description, not a brand: Maggi is 'instant noodles', atta is 'wheat flour', Surf is 'washing powder detergent', Parle-G is 'biscuits', a cold drink like Coke is 'aerated drink with added sugar'. Add 'packed' or 'loose' if the owner said so.",
      inputSchema: z.object({ item: z.string().min(2).max(200).describe("Generic English description of the goods") }),
      execute: async ({ item }) => {
        if (!knowledge) return { status: "no_knowledge", hint: "Tell the owner GST lookups aren't set up in Munshi yet." };
        let passages: GstPassage[];
        try {
          passages = await knowledge.searchGst(item, 5);
        } catch (error) {
          console.error("[munshi] GST lookup failed:", error instanceof Error ? error.message : error);
          return { status: "knowledge_unavailable", hint: "The GST lookup didn't answer. Tell the owner to try again in a minute." };
        }
        if (passages.length === 0) return { status: "not_found", item, hint: "No official entry matched. Say so, and suggest the owner checks with their CA." };
        return {
          status: "found",
          item,
          entries: passages.map(gstEntry),
          hint: "Answer only from these entries: the total GST first, then the notification and S. No. it comes from. If loose and packed goods differ, give both. If the owner asked for the HSN code, give it first; when it has only 2 digits, say it is the chapter the notification names, and that the full code is on the supplier's bill or with their CA. If no entry clearly covers the item, say you aren't sure and suggest checking with their CA. Never give a rate that isn't here.",
        };
      },
    }),

    supplierDues: tool({
      description:
        "What the shop owes a supplier or wholesaler (their orders not yet paid) and where a payment would go. Use it for \"Sharma Traders ko kitna dena hai?\" and \"wholesaler ka kitna baaki hai?\", and call it before paySupplier; tell the owner the amount and the account.",
      inputSchema: z.object({
        supplierName: z.string().optional().describe("The supplier the owner named. Leave out when they named none."),
        amount: Rupees.optional().describe("The amount the owner said to pay, if they named one ('Sharma ko 100 de do' is 100). Leave out if they didn't."),
      }),
      execute: async ({ supplierName, amount }, { messages }) => {
        // The owner's own amount, read from their message when the model didn't pass it: live,
        // "Sharma Traders ko 100 rupaye payment kar do" twice got "poora 3,900 payment karun?".
        // "Rohan ne 100 diye aur Sharma Traders ko kitna dena hai?": the ₹100 is Rohan's, not a payment.
        const howMuch = asksHowMuch(lastOwnerText(messages));
        if (!howMuch) amount ??= amountInWords(lastOwnerText(messages)) ?? undefined;
        if (!supplierName || ANY_SUPPLIER.test(supplierName.trim())) {
          const names = (await store.listSuppliers()).map((s) => s.name);
          if (supplier && !names.some((n) => n.toLowerCase() === supplier.name.toLowerCase())) names.push(supplier.name);
          const all = await Promise.all(names.map(async (name) => ({ name, owed: owedIn(await store.supplierAccount(name)) })));
          const owing = all.filter((s) => s.owed > 0);
          if (owing.length !== 1) {
            return {
              status: "all_suppliers",
              suppliers: owing.map((s) => ({ name: s.name, owed: formatINR(s.owed) })),
              totalOwed: formatINR(owing.reduce((sum, s) => sum + s.owed, 0)),
              hint: owing.length ? "Tell the owner how much each supplier is owed, and the total. To pay, ask which one." : "Nothing is due to any supplier. Tell the owner.",
            };
          }
          supplierName = owing[0]!.name;
        }
        const r = await resolveSupplier(store, supplierName);
        const name = r.ok ? r.supplier.name : supplierName;
        const account = await store.supplierAccount(name);
        const orders = account.due;
        const due = orders.reduce((sum, o) => sum + o.totalPaise, 0);
        const waiting = owedIn(account) - due;
        const unpaid = orders.slice(0, 5).map((o) => ({
          orderId: o.orderRef,
          amount: formatINR(o.totalPaise),
          ...(o.ofPaise ? { partPaid: `${formatINR(o.totalPaise)} left of ${formatINR(o.ofPaise)}` } : {}),
          ...(o.goods ? { goods: o.goods } : {}),
          date: o.createdAt.slice(0, 10),
        }));
        const open = {
          ...(orders.length > 5 ? { moreUnpaidOrders: orders.length - 5 } : {}),
          ...(waiting > 0 ? { waitingOnPaymentPage: account.pages.map((p) => ({ amount: formatINR(p.amountPaise), ...(p.goods ? { goods: p.goods } : {}) })) } : {}),
          // Named totalDue beside a waiting page, what can be paid now was read out as the total.
          // With an amount named, it isn't needed at all.
          ...(waiting > 0 ? { totalOwed: formatINR(due + waiting), ...(amount ? {} : { payableNow: formatINR(due) }) } : { totalDue: formatINR(due) }),
          ...(account.advancePaise ? { paidBeyondOrders: formatINR(account.advancePaise) } : {}),
        };
        if (!r.ok) return { ...r.result, unpaidOrders: unpaid, ...open };
        // Past payments, each with its date: live, "pay kar diya?" was answered with a payment two
        // days old as if it were today's, from the chat's memory.
        const paid = ((await store.recentSupplierPayouts?.(r.supplier.id)) ?? []).slice(0, 3).map((p) => ({
          amount: formatINR(p.amountPaise),
          status: p.status,
          on: indianDate(p.at),
          ...(p.paidBy ? { how: `${p.paidBy}, by the owner` } : {}),
          ...(p.utr ? { utr: p.utr } : {}),
        }));
        const history = paid.length ? { recentPayments: paid, paymentsNote: PAST_PAYMENTS_NOTE } : {};
        if (!r.supplier.account || !r.supplier.verified) {
          return { status: "no_payout_account", supplier: name, unpaidOrders: unpaid, ...open, ...history, hint: `If the owner asked how much is owed, tell them ${formatINR(due + waiting)}. ${ADD_ACCOUNT_HINT}` };
        }
        // Asked and answered already ("₹17,472 pay karein?" "haan"): only for an amount that is really owed.
        const saidYesTo = agreedAmount(messages);
        const agreed = !amount || amount === saidYesTo ? saidYesTo : null;
        const agreedPaise = agreed ? rupeesToPaise(agreed) : null;
        const owed = agreedPaise !== null && (agreedPaise === due || orders.some((o) => o.totalPaise === agreedPaise));
        if (owed) {
          return {
            status: "dues",
            supplier: name,
            payTo: r.supplier.account,
            unpaidOrders: unpaid,
            ...open,
            ownerAgreed: formatINR(agreedPaise),
            ...history,
            hint: `The owner has just said yes to paying ${formatINR(agreedPaise)}. Call paySupplier now with ${agreed}; the app shows them a button. Don't ask again, and never change the amount to the whole due.`,
          };
        }
        const askedPaise = amount ? rupeesToPaise(amount) : null;
        return {
          status: "dues",
          supplier: name,
          payTo: r.supplier.account,
          unpaidOrders: unpaid,
          ...open,
          ...(askedPaise ? { ownerAsked: formatINR(askedPaise) } : {}),
          ...history,
          hint: `${askedPaise && howMuch ? `First tell the owner ${formatINR(due + waiting)} is owed in all. ` : ""}${payQuestionHint(askedPaise, due, waiting)}`,
        };
      },
    }),

    recordSupplierPayment: tool({
      description:
        "Save money the owner has ALREADY given a supplier or wholesaler themselves, outside Munshi: cash, or from their own UPI app or bank (\"Sharma Traders ko 500 cash diye\", \"wholesaler ko 2000 de diye\", \"paid Sharma 500 on GPay\"). Lowers what the shop owes them. Moves no money. Never for a request to pay (\"500 bhej do\", \"payment kar do\"): that is supplierDues, then paySupplier.",
      inputSchema: z.object({
        supplierName: z.string().optional().describe("The supplier the owner named. Leave out when they only said 'supplier' or 'wholesaler'."),
        amount: Rupees,
        method: z.enum(Object.keys(PAID_BY) as [PaidBy, ...PaidBy[]]).default("cash").describe("How they gave it. cash unless they said UPI (GPay, PhonePe, Paytm), bank transfer or cheque"),
        confirmedNew: ConfirmedNew,
      }),
      execute: async ({ supplierName, amount, method, confirmedNew }, { messages }) => {
        const r = await resolvePaidSupplier(store, supplierName, supplier?.name);
        if (!r.ok) return r.result;
        const amountPaise = rupeesToPaise(amount);
        const key = `${r.supplier.name} ${amountPaise}`;
        // Two calls can also run at once: the second must find the first before anything is awaited.
        const running = givenThisTurn.get(key);
        const earlier = running && (await running.catch(() => null));
        if (earlier?.status === "recorded") return { ...earlier, status: "already_saved" };
        // Saved since the owner's message by a run whose reply came back empty: its retry has tools of its own.
        const turn = messages.slice(messages.map((m) => m.role).lastIndexOf("user") + 1);
        const before = completedActions(turn).find((a) => a.tool === "recordSupplierPayment" && a.output.supplier === r.supplier.name && a.output.amount === formatINR(amountPaise));
        if (before) return { ...before.output, status: "already_saved" };
        // "cash" is also what the model says when the owner didn't say how: go by their own words.
        const words = lastOwnerText(messages);
        const byHand = words ? saysByHand(words) : method !== "upi" && method !== "bank";
        const paidBy = words && !saysNotCash(messages) ? "cash" : (method ?? "cash");
        const saving = saveGiven(r.supplier, amountPaise, paidBy, Boolean(confirmedNew) && repeatConfirmed(messages, r.supplier.name, formatINR(amountPaise)), byHand);
        givenThisTurn.set(key, saving);
        return saving;
      },
    }),

    paySupplier: tool({
      description:
        "Pay a supplier or wholesaler through Cashfree: pays the amount from the shop's Cashfree balance to the UPI ID or bank account the owner added and confirmed in Munshi's dashboard, or, if the balance can't pay, makes a Cashfree payment page the owner pays, which Cashfree sends on to the supplier. Moves real money, so call it only after supplierDues and the owner's yes; the owner then approves it with a button.",
      inputSchema: z.object({ supplierName: z.string(), amount: Rupees }),
      execute: async ({ supplierName, amount }) => {
        const r = await resolveSupplier(store, supplierName);
        if (!r.ok) return r.result;
        if (!r.supplier.account || !r.supplier.verified) return { status: "no_payout_account", supplier: r.supplier.name, hint: ADD_ACCOUNT_HINT };
        const amountPaise = rupeesToPaise(amount);
        // An order of exactly this amount is the one being paid, so it stops showing as due.
        const order = (await store.unpaidSupplierOrders(r.supplier.name)).find((o) => o.totalPaise === amountPaise);

        let payout;
        try {
          payout = await store.paySupplier({ supplier: r.supplier, amountPaise, supplierOrderId: order?.id });
        } catch (error) {
          console.error("[munshi] supplier payout failed:", error instanceof Error ? error.message : error);
          return {
            status: "payout_failed",
            supplier: r.supplier.name,
            amount: formatINR(amountPaise),
            hint: "The payment was NOT made (the payment service didn't take it). Tell the owner nothing left their account and to try again later.",
          };
        }
        await store.audit("supplier_payout", { supplierId: r.supplier.id, payoutId: payout.id, amountPaise, status: payout.status });
        const base = { supplier: r.supplier.name, amount: formatINR(amountPaise), to: r.supplier.account, ...(order ? { forOrder: order.orderRef } : {}) };
        if (payout.status === "success") {
          return { status: "paid", ...base, utr: payout.utr, hint: `Paid from the owner's Cashfree balance: tell them ${base.amount} reached ${r.supplier.name}${payout.utr ? ", with the UTR" : ""}.` };
        }
        if (payout.status === "failed") {
          return { status: "payout_failed", ...base, reason: payout.reason, hint: "Tell the owner the payment failed, why, and that nothing was paid." };
        }
        if (payout.paymentUrl) {
          // The fallback: the balance couldn't pay (reason says why) or isn't set up.
          const instead = payout.reason ? `Paying from the Cashfree balance didn't work (${payout.reason}), so instead a` : "A";
          return {
            status: "pay_link",
            ...base,
            url: payout.paymentUrl,
            ...(payout.reason ? { balanceFailed: payout.reason } : {}),
            hint: `${instead} Cashfree payment page for ${base.amount} to ${r.supplier.name} is ready, and Munshi sends it to the owner with this reply. Tell the owner to open it and pay; Cashfree sends the money on to ${r.supplier.name}, and Munshi confirms once it is paid. Nothing is paid until they pay on that page: never say it is paid.`,
          };
        }
        return {
          status: "payout_started",
          ...base,
          hint: "Cashfree has taken the payment from the owner's Cashfree balance but not confirmed it yet: it can still be refused. Tell the owner it has started and that Munshi will message them as soon as Cashfree says it reached the supplier or failed. Never say it has reached them.",
        };
      },
    }),

    checkGstPortal: tool({
      description:
        "Look something up on the official GST portal with a web browser, such as an item's HSN code, only when lookupGst found no clear entry or the owner asks for the portal. Not for tagging a product: use lookupGst, then setProductGst. It runs in the background for about a minute, and Munshi messages the owner what the portal shows.",
      inputSchema: z.object({ question: z.string().min(5).max(200).describe("What to find, in English, e.g. 'What is the HSN code for makhana (fox nut)?'") }),
      execute: async ({ question }) => {
        if (!portal) return { status: "browsing_off", hint: "Tell the owner Munshi can't check the GST portal yet." };
        let started;
        try {
          started = await portal.start(question);
        } catch (error) {
          console.error("[munshi] couldn't start a GST portal lookup:", error instanceof Error ? error.message : error);
          return { status: "portal_unavailable", hint: "Tell the owner the GST portal can't be checked right now; try again later." };
        }
        // The answer arrives as a message on Telegram (or WhatsApp). Live, a web-only shop was told
        // "it will come on Telegram" with nothing linked, and the answer went nowhere.
        if (started === "no_inbox") {
          return {
            status: "no_inbox",
            hint: "Nothing was looked up: the portal's answer is sent on Telegram, and this shop hasn't connected it. Tell the owner to tap Connect Telegram on the dashboard, then ask again.",
          };
        }
        return {
          status: "checking_portal",
          question,
          hint: "Tell the owner Munshi is checking the official GST portal and will message what it finds in about a minute. Don't guess the answer.",
        };
      },
    }),

    makeChart: tool({
      description:
        "Draw a chart of the shop's own numbers (sales, udhaar, payments, expenses, stock) for 'is mahine ki sale chart mein dikhao' or 'udhaar ka graph'. You write a short Python program; it runs in an isolated sandbox over the khata's data and the picture is sent to the owner.",
      inputSchema: z.object({
        title: z.string().min(3).max(80).describe("The chart's title, in English"),
        about: z
          .enum(CHART_TOPICS)
          .describe("What it shows: sales (cash and udhaar, what 'sale' means in a kirana), cash_sales (only if the owner says cash only), udhaar, payments (money customers paid), expenses, stock, or other"),
        period: z
          .enum(CHART_PERIODS)
          .default("last_30_days")
          .describe("The days it covers: this_month for 'is mahine', last_month for 'pichhle mahine', last_7_days for 'is hafte'"),
        code: z.string().min(20).max(6000).describe(CHART_CODE_GUIDE),
      }),
      execute: async ({ title, about, period, code }) => {
        if (!charts) return { status: "charts_off", hint: "Tell the owner charts aren't set up in Munshi yet." };
        const window = chartWindow(period);
        const [entries, customers, products] = await Promise.all([store.recentEntries(2000, undefined), store.listCustomers(), store.listProducts()]);
        const { files, ledgerRows, totals } = chartFiles(entries, customers, products, window);
        const nothingHint = "No picture was drawn. Tell the owner in one sentence what summary says. Don't call makeChart again for this.";
        // Counted here, not by the program: an empty period gets a sentence, never an empty picture.
        const missing = nothingToChart(about, totals, products.length, window);
        if (missing) return { status: "nothing_to_chart", period: window.label, summary: missing, hint: nothingHint };
        if (salesChartSkipsUdhaar(about, code)) {
          return {
            status: "chart_error",
            error: "This sales chart leaves out udhaar. In a kirana udhaar is a sale: draw daily.csv's cash_sales and udhaar as stacked bars (or its sales column).",
            hint: "Fix the program and call makeChart again.",
          };
        }

        let result;
        try {
          result = await charts.run({ code, files });
        } catch (error) {
          console.error("[munshi] chart sandbox failed:", error instanceof Error ? error.message : error);
          return { status: "chart_unavailable", hint: "The chart service didn't respond. Tell the owner to try again in a minute." };
        }
        // The program found nothing to draw for the question: say so, no empty picture.
        const nothing = result.ok ? null : result.stdout?.match(new RegExp(`${NOTHING_TO_CHART}:?\\s*(.*)`));
        if (nothing) return { status: "nothing_to_chart", period: window.label, summary: nothing[1]?.trim() || "nothing to chart", hint: nothingHint };
        if (!result.ok) {
          return {
            status: "chart_error",
            error: result.error,
            hint: "The program failed. Fix it and call makeChart again; if it fails twice, tell the owner the chart couldn't be made.",
          };
        }
        const chart = await store.saveChart({ title, png: result.png });
        return {
          status: "chart_ready",
          chartId: chart.id,
          title,
          period: window.label,
          entries: ledgerRows,
          ...(about === "stock" ? {} : { totals: chartTotals(totals) }),
          summary: result.stdout,
          hint: "The chart is shown to the owner. Reply in one short sentence: amounts from totals (counted from the khata), anything else (like the highest day) from summary.",
        };
      },
    }),

    checkPayment: tool({
      description:
        "Check whether a customer's UPI link or QR has been paid, and update the khata if so. Use for 'X ka payment aaya?' or 'did X pay?'. Omit customerName to check everyone.",
      inputSchema: z.object({ customerName: z.string().optional() }),
      execute: async ({ customerName }) => {
        let customer: Customer | undefined;
        if (customerName) {
          const r = await resolveCustomer(store, customerName);
          if (!r.ok) return r.result;
          customer = r.customer;
        }
        const { paidPaise, stillOpen } = await store.checkPayments(customer?.id);
        const [balance] = customer ? await store.balances(customer.id) : [];
        const owed = balance ? dues(balance.outstandingPaise) : {};
        if (paidPaise > 0) return { status: "payment_received", customer: customer?.name, received: formatINR(paidPaise), stillWaitingOn: stillOpen, ...owed };

        // Cashfree's webhook usually records a payment before the owner asks: live on 22 Dec, one paid
        // a minute earlier was answered with "no payment came".
        const [entries, customers] = await Promise.all([store.recentEntries(100, customer?.id), customer ? [customer] : store.listCustomers()]);
        const names = new Map(customers.map((c) => [c.id, c.name]));
        const recentPayments = entries
          .filter((e) => e.kind === "payment_received" && Date.now() - Date.parse(e.createdAt) < RECENT_PAYMENT_MS)
          .slice(0, 5)
          .map((e) => ({ customer: names.get(e.customerId ?? "") ?? "a customer", amount: formatINR(e.amountPaise), at: indianTime(e.createdAt), ...(e.note ? { note: e.note } : {}) }));
        // With a request still open, the last payment was for something earlier: this one isn't paid.
        const already = recentPayments.length > 0 && stillOpen === 0;
        return {
          status: already ? "already_received" : "no_new_payment",
          customer: customer?.name,
          received: already ? recentPayments[0]!.amount : formatINR(0),
          stillWaitingOn: stillOpen,
          ...(recentPayments.length ? { recentPayments } : {}),
          ...owed,
          ...(already
            ? { hint: "Yes, it came and is already in the khata: say the latest payment's amount and time. Never say no payment came." }
            : recentPayments.length
              ? { hint: "The open request isn't paid yet. The payments listed came earlier and are already in the khata." }
              : {}),
        };
      },
    }),
  };
}

export type KhataTools = ReturnType<typeof createKhataTools>;

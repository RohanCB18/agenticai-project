import { isStepCount, type LanguageModel, type ModelMessage, tool, ToolChoiceViolationError, ToolLoopAgent } from "ai";
import { z } from "zod";
import { findMentions } from "./mentions";
import { lowProducts, nextToRunLow, paiseOf } from "./restock";
import { rankProducts, tooClose } from "./staples";
import type { KhataStore, Product } from "./store";
import { askFor, type SupplierAgent, type SupplierQuote } from "./supplier";

// The restock agent. When something runs low, this wakes up on its own, looks into it (sales, what
// is already on its way, what the owner has said, what the wholesaler says) and decides what to
// order, how much, or to wait, with a reason for each product. The model picks every step.
//
// What it can't do is spend money or invent a fact. Prices come only from the wholesaler's signed
// quote, made for exactly what it decided; `decide` is checked by plain code, which sends a bad plan
// back with what is wrong, and the agent tries again; and an accepted plan is only a question to the
// owner, who presses the button.
// When no plan is accepted, the caller falls back to the fixed rule in restock.ts.

/** Rounds of the loop: every way of looking once, and a few tries at deciding. */
const MAX_ROUNDS = 12;
/**
 * How often it may use each way of looking. The shop's records don't change while it thinks, and
 * live, with no limit, Sarvam asked for the same sales figures a dozen times and never decided.
 */
const LOOKS = { productFacts: 1, ordersOnTheWay: 1, ownerNotes: 1, runningLowNext: 1, askWholesaler: 1, getQuote: 2 } as const;
type Look = keyof typeof LOOKS;
/** What it has to have looked at, in whatever order it likes, before it can ask for prices or decide. */
const LOOK_FIRST: Look[] = ["productFacts", "ordersOnTheWay", "ownerNotes"];
/** How many days of sales an order is meant to cover, on top of the alert level. */
const COVER_DAYS = 7;
/** An order older than this that never came isn't counted as on its way. */
const ORDER_COMING_MS = 7 * 86_400_000;
/** The most stock an order may leave on the shelf: this many days of sales, or six times the alert level. */
const MAX_DAYS_OF_STOCK = 30;
/**
 * Something that ran low and lasts no longer than this can't be left out. With stock for longer, low or
 * not, it is only ordered to reach the wholesaler's minimum. One line for both, so that the same shelf
 * gets the same answer each time.
 */
const PLENTY_DAYS = 14;

export type Advised = { product: Product; why: string };

export type RestockAdvice = {
  action: "order" | "wait";
  /** The quote to order, signed by the wholesaler. Null when waiting. */
  quote: SupplierQuote | null;
  /** What is in the order, and why. */
  order: Advised[];
  /** What ran low but isn't being ordered, and why. */
  left: Advised[];
  /** What it did, in order, for the activity feed: "sales", "orders on the way", "quote"... */
  trail: string[];
  rounds: number;
  /** Plans the checks sent back before this one. */
  sentBack: number;
};

export type RestockAgentOptions = {
  model: LanguageModel;
  store: KhataStore;
  supplier: SupplierAgent;
  shopName: string;
  /** What just ran low. */
  low: Product[];
  /** What the owner has told Munshi that bears on this, by meaning. Without it, every saved fact is shown. */
  recall?: (about: string) => Promise<string | null>;
  /** How the owner answered the latest restock asks, e.g. "20 Dec: Poha, said no". */
  pastAnswers?: () => Promise<string[]>;
  now?: Date;
  abortSignal?: AbortSignal;
};

const tidy = (n: number) => Number(n.toFixed(n < 10 ? 1 : 0));
const amount = (quantity: number, unit: string) => `${Number(quantity.toFixed(3))} ${unit}`;
const indianTime = (at: Date) => at.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit", hour12: true });

/** Every number in a text: "₹5,405.68 for 12.5 kg" → [5405.68, 12.5]. */
export const numbersIn = (text: string) => [...text.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => Number(m[0].replace(/,/g, ""))).filter(Number.isFinite);

/** Numbers a reason states that nothing it was shown says. Rounding is fine: 3.7 days may be "4 days". */
export function unsupportedNumbers(reason: string, shown: Iterable<number>): number[] {
  const known = [...shown];
  return numbersIn(reason).filter((n) => !known.some((k) => Math.abs(k - n) < 0.051 || Math.round(k) === n || Math.floor(k) === n));
}

/** "20 kg is on its way", but not "nothing is on its way". */
const saysComing = (reason: string) => SAYS_COMING.test(reason.replace(/\b(?:nothing|none|no|not|isn't)\b[^.,;]*/gi, ""));
const SAYS_COMING = /\bon (?:its|the|their) way\b|\balready (?:been )?(?:ordered|coming)\b|\bis coming\b|\barriv(?:es|ing)\b|\bnext delivery\b/i;

/** What the shop's records say about each product, worked out once for the tools and the checks. */
async function shopFacts(store: KhataStore, now: Date) {
  const since = (days: number) => new Date(now.getTime() - days * 86_400_000);
  const [products, week, month, orders] = await Promise.all([
    store.listProducts(),
    store.soldSince?.(since(7)) ?? new Map<string, number>(),
    store.soldSince?.(since(30)) ?? new Map<string, number>(),
    store.recentSupplierOrders?.(10) ?? [],
  ]);
  const coming = orders.filter((o) => o.status === "confirmed" && now.getTime() - Date.parse(o.orderedAt) < ORDER_COMING_MS);
  const onTheWay = new Map<string, number>();
  for (const order of coming) {
    for (const line of order.lines) {
      const [match] = rankProducts(line.requested ?? line.item, products, 0.75);
      if (match) onTheWay.set(match.item.id, (onTheWay.get(match.item.id) ?? 0) + line.quantity);
    }
  }
  /** Sold a day: over the last week, or the last month when the week had none. */
  const perDay = (p: Product) => {
    const inWeek = week.get(p.id) ?? 0;
    return inWeek > 0 ? inWeek / 7 : (month.get(p.id) ?? 0) / 30;
  };
  const daysLeft = (p: Product) => (perDay(p) > 0 ? Math.max(0, p.stockQty) / perDay(p) : null);
  /** The sum the agent starts from, done here because Sarvam gets it wrong. */
  const weeksOrder = (p: Product) => Math.max(0, Math.ceil(perDay(p) * COVER_DAYS + (p.reorderLevel ?? 0) - Math.max(0, p.stockQty) - (onTheWay.get(p.id) ?? 0)));
  const view = (p: Product) => {
    const days = daysLeft(p);
    return {
      product: p.name,
      inStock: amount(p.stockQty, p.unit),
      alertLevel: p.reorderLevel === null ? "none" : amount(p.reorderLevel, p.unit),
      soldInLast7Days: amount(week.get(p.id) ?? 0, p.unit),
      soldInLast30Days: amount(month.get(p.id) ?? 0, p.unit),
      sellsPerDay: `${tidy(perDay(p))} ${p.unit}`,
      daysOfStockLeft: days === null ? "not selling, so it can't be worked out" : tidy(days),
      ...(onTheWay.has(p.id) ? { alreadyOnTheWay: amount(onTheWay.get(p.id)!, p.unit) } : {}),
      usualOrder: perDay(p) > 0 ? amount(weeksOrder(p), p.unit) : "0, it isn't selling",
    };
  };
  return { products, coming, onTheWay, perDay, daysLeft, weeksOrder, view };
}
type ShopFacts = Awaited<ReturnType<typeof shopFacts>>;

/** Whether what is on its way brings a product back over its alert level. */
const covered = (facts: ShopFacts, p: Product) => facts.onTheWay.has(p.id) && p.stockQty + facts.onTheWay.get(p.id)! > (p.reorderLevel ?? 0);

/** The most of a product one order may ask for, so a misread number can't fill the shop with it. */
export function mostToOrder(p: Product, perDay: number) {
  const alert = p.reorderLevel ?? 0;
  return Math.max(1, Math.ceil(Math.max(6 * alert, perDay * MAX_DAYS_OF_STOCK + 2 * alert) - p.stockQty));
}

const RULES = `You are Munshi's restock agent for a small Indian shop. You work alone in the background: some goods have just run low, and you find out what the owner should order from the wholesaler, like a careful shopkeeper would. Enough not to run out, not so much that money sits on the shelf.

You work only by calling tools. First look, in whatever order makes sense:
- productFacts: how fast something sells, how many days are left, whether more is already on its way, and usualOrder: what covers 7 days of sales plus the alert level.
- ordersOnTheWay: what was ordered and when it arrives.
- ownerNotes: what the owner has said that may change this (a regular's weekly order, a festival, goods they no longer want), and how they answered earlier restock questions.
Then, if it helps:
- runningLowNext: what will be low soon, to add when an order is under the wholesaler's minimum.
- getQuote: what the wholesaler would charge, how it packs things, and how many days each quantity would last.
- askWholesaler: a question in words, such as whether they have a substitute. Never name a customer to them.
Last:
- decide: your final answer, for every product that ran low and anything you add. It is checked. If it comes back with problems, change what they say and decide again; never send the same answer twice.

How to decide:
- The owner's word comes first. Goods they said they don't want any more: ownerSaidNo true and quantity 0, even when sold out.
- Already on its way: quantity 0.
- Hasn't sold for a month: quantity 0.
- More than ${PLENTY_DAYS} days of stock left, and the owner's notes ask for no more: quantity 0. You look at it again tomorrow.
- Otherwise order it: usualOrder, plus what the owner's notes say is needed on top. A regular who takes 20 kg every week means extraNeeded 20.
- A quantity over 0 means the shop gets it; 0 means it doesn't. Check that each quantity agrees with its reason.

Each reason is one short sentence in plain English, for the owner to read ("Sells 2 kg a day, so 4 days are left."). Base it on how fast it sells, how many days are left, what is on its way, or what the owner said, and use only numbers the tools gave you for that product. Don't guess at anything else, and don't mention the price or how much to order: the owner sees those next to it.`;

/** Runs the agent. Null when no plan of its passed the checks; throws when the model can't be reached. */
export async function runRestockAgent(options: RestockAgentOptions): Promise<RestockAdvice | null> {
  const { model, store, supplier, shopName, low, recall, pastAnswers, now = new Date(), abortSignal } = options;
  const facts = await shopFacts(store, now);
  const isLow = new Set(low.map((p) => p.id));
  const trail: string[] = [];
  let sentBack = 0;
  let latest: Quoted | null = null;
  let accepted: Pick<RestockAdvice, "action" | "quote" | "order" | "left"> | null = null;
  /** Numbers that belong to no single product: notes, delivery times, totals. */
  const general = new Set<number>([7, 30]);
  /** Numbers the quotes gave about one product. */
  const quoted = new Map<string, number[]>();
  /** What the owner said, as the agent saw it. */
  const ownerSaid: string[] = [];
  /** The owner's notes, one a line, and the products whose notes it was already asked to look at again. */
  let notesRead: string[] = [];
  const asksAboutNotes = new Set<string>();
  /** What the wholesaler said it doesn't have. */
  const unavailable = new Set<string>();
  let wholesalerDown = false;
  let quotesAsked = 0;
  /** What was wrong with its plans so far, the latest first. */
  let review: string[] = [];
  const show = <T>(result: T): T => {
    for (const n of numbersIn(JSON.stringify(result))) general.add(n);
    return result;
  };

  const find = (name: string): Product | null => {
    const matches = rankProducts(name, facts.products, 0.75);
    return matches[0] && !tooClose(matches) ? matches[0].item : null;
  };

  /** Why a product that ran low can't be left out. Null when it can. */
  const cantLeaveOut = (p: Product, ownerSaidNo: boolean): string | null => {
    if (covered(facts, p) || unavailable.has(p.id)) return null;
    // "Don't order Lifebuoy any more": the owner's word goes before the shelf's, if they spoke of it at all.
    if (ownerSaidNo && findMentions(ownerSaid.join("\n"), [], [p]).length) return null;
    const days = facts.daysLeft(p);
    const some = `Its quantity can't be 0: make it ${Math.max(1, facts.weeksOrder(p))} ${p.unit} or more.`;
    if (p.stockQty <= 0) return `${p.name} is out of stock and none is on its way. ${some}`;
    if (days === null || days > PLENTY_DAYS) return null;
    const refused = findMentions(ownerSaid.join("\n"), [], [p]).length ? " Only if the owner's notes say they don't want it any more: set ownerSaidNo to true instead." : "";
    return `${p.name} runs out in about ${tidy(days)} days and not enough is on its way. ${some}${refused}`;
  };

  /**
   * A quantity the owner's notes give for a product, when the plan says nothing extra is needed. Asked
   * once: with "Fatima takes 30 kg rice every Saturday" in front of it, Sarvam still chose to wait.
   */
  const overlookedNote = (p: Product): string | null => {
    const note = notesRead.find((line) => /\d/.test(line) && findMentions(line, [], [p]).length > 0);
    if (!note || asksAboutNotes.has(p.id)) return null;
    asksAboutNotes.add(p.id);
    return `The owner's notes say: "${note.replace(/^- /, "").slice(0, 200)}". If the shop needs more ${p.name} for that, put how much in extraNeeded. If not, leave extraNeeded at 0.`;
  };

  /** Not low, but near enough that adding it to an order makes sense. */
  const soonLow = (p: Product) => {
    const days = facts.daysLeft(p);
    return lowProducts([p]).length > 0 || p.stockQty < 2 * (p.reorderLevel ?? 0) || (days !== null && days < 7);
  };

  /**
   * Lasts for weeks as it is. Live stock, 23 Dec 2026: with rava low, 12 litres of ghee (₹7,440, 42 days
   * left) were added to reach a ₹1,000 minimum, and Surf Excel with 21 days left was ordered or not by turns.
   */
  const canWait = (p: Product) => {
    if (p.stockQty <= 0) return false;
    const days = facts.daysLeft(p);
    return days === null ? !isLow.has(p.id) : days > PLENTY_DAYS;
  };

  /** What else would bring an order to the wholesaler's minimum, with quantities, the most sensible first. */
  const waysToMinimum = async (quote: SupplierQuote, wanted: Wanted[]): Promise<string[]> => {
    const missing = (paiseOf(quote.minimumOrder) ?? 0) - quote.totalPaise;
    const next = nextToRunLow(facts.products, new Set([...isLow, ...wanted.map((w) => w.product.id)]))
      .filter((p) => !covered(facts, p) && !unavailable.has(p.id) && (facts.daysLeft(p) ?? Infinity) <= MAX_DAYS_OF_STOCK)
      .slice(0, 4);
    // One of each, which comes back as one whole pack: a pack dearer than the minimum itself isn't offered.
    const packs = next.length ? await supplier.quote(next.map((p) => askFor(p, 1)), shopName).catch(() => null) : null;
    const way = (p: Product, line: SupplierQuote["lines"][number] | undefined, have: number) => {
      const paise = line ? lineAmount(line) : 0;
      if (!line || paise <= 0) return [];
      const quantity = Math.max(line.quantity, have + Math.ceil(missing / (paise / line.quantity)));
      const lasts = facts.perDay(p) > 0 ? (Math.max(0, p.stockQty) + quantity) / facts.perDay(p) : null;
      return quantity <= mostToOrder(p, facts.perDay(p)) ? [{ p, quantity, lasts }] : [];
    };
    const more = wanted.flatMap(({ product: p }) => {
      const line = lineFor(quote, p);
      return way(p, line, line?.quantity ?? 0).map((w) => ({ ...w, text: `make ${p.name} ${w.quantity} ${p.unit}${w.lasts === null ? "" : `, which lasts about ${tidy(w.lasts)} days`}` }));
    });
    const others = next.flatMap((p) => {
      const line = packs ? lineFor(packs, p) : undefined;
      if (line && lineAmount(line) > (paiseOf(quote.minimumOrder) ?? 0)) return [];
      return way(p, line, 0).map((w) => ({ ...w, text: `add ${p.name} ${w.quantity} ${p.unit} (not low yet, but next: about ${tidy(facts.daysLeft(p)!)} days left)` }));
    });
    const good = [...more.filter((w) => w.lasts === null || w.lasts <= MAX_DAYS_OF_STOCK), ...others];
    return (good.length ? good : more).slice(0, 3).map((w) => w.text);
  };

  /** What can be ordered of what it asked for, and what was left out or cut down, in words. */
  const allowed = (asked: Wanted[]) => {
    const wanted: Wanted[] = [];
    const changed: string[] = [];
    for (const { product: p, quantity } of asked) {
      const most = mostToOrder(p, facts.perDay(p));
      if (covered(facts, p)) changed.push(`${p.name} left out: ${amount(facts.onTheWay.get(p.id)!, p.unit)} is already on its way.`);
      else if (!isLow.has(p.id) && !soonLow(p)) changed.push(`${p.name} left out: it isn't running low.`);
      else if (!isLow.has(p.id) && p.stockQty > 0 && facts.perDay(p) === 0) changed.push(`${p.name} left out: it isn't selling.`);
      else {
        if (quantity > most) changed.push(`${p.name} cut to ${amount(most, p.unit)}: ${quantity} is far more than this shop sells.`);
        wanted.push({ product: p, quantity: Math.min(quantity, most) });
      }
    }
    return { wanted, changed };
  };

  /** The wholesaler's signed quote. The same goods and quantities are asked for once. */
  const priceOf = async (wanted: Wanted[]): Promise<SupplierQuote> => {
    const asked = wanted.map((w) => `${w.product.id}:${w.quantity}`).sort().join("|");
    if (latest?.asked === asked) return latest.quote;
    trail.push("quote");
    try {
      const quote = await supplier.quote(wanted.map((w) => askFor(w.product, w.quantity)), shopName);
      latest = { quote, asked };
      for (const { product: p } of wanted) if (!lineFor(quote, p)) unavailable.add(p.id);
      return quote;
    } catch (error) {
      wholesalerDown = true;
      throw error;
    }
  };

  const tools = {
    productFacts: tool({
      description: "Stock, sales in the last 7 and 30 days, days of stock left, and what is already on its way, for products of the shop.",
      inputSchema: z.object({ products: z.array(z.string()).min(1).max(12).describe("Product names") }),
      execute: async ({ products }) => {
        trail.push("sales");
        return products.map((name) => {
          const p = find(name);
          return p ? facts.view(p) : { product: name, problem: "The shop has no product by this name." };
        });
      },
    }),
    ordersOnTheWay: tool({
      description: "Orders already placed with the wholesaler that haven't arrived: what is in them and when each is due. Asks the wholesaler where they are.",
      inputSchema: z.object({}),
      execute: async () => {
        trail.push("orders on the way");
        if (facts.coming.length === 0) return { orders: [], note: "Nothing is on its way." };
        const orders = await Promise.all(
          facts.coming.slice(0, 4).map(async (o) => {
            const status = await supplier.delivery?.({ orderId: o.orderRef, quoteId: o.quoteId, orderedAt: o.orderedAt }).catch(() => null);
            const due = status?.status === "on_the_way" ? indianTime(new Date(status.expectedAt)) : status?.status === "delivered" ? "arriving now" : (o.deliverySlot ?? "not known");
            return { items: o.lines.map((l) => `${l.requested ?? l.item} ${amount(l.quantity, l.unit)}`), due };
          }),
        );
        return show({ orders });
      },
    }),
    ownerNotes: tool({
      description: "What the owner has told Munshi that may matter to this order (regulars' orders, festivals, goods they don't want), and how they answered earlier restock questions.",
      inputSchema: z.object({ about: z.string().max(200).describe('What you want to know, e.g. "poha, rice, weekly orders"') }),
      execute: async ({ about }) => {
        trail.push("your notes");
        const [notes, answers] = await Promise.all([recall ? recall(about) : everyFact(store), pastAnswers?.() ?? []]);
        notesRead = (notes ?? "").split("\n").filter(Boolean);
        ownerSaid.push(notes ?? "", ...answers.filter((a) => a.endsWith("said no")));
        return show({ notes: notes?.slice(0, 2500) || "The owner has said nothing about this.", ...(answers.length ? { earlierRestockQuestions: answers.slice(0, 6) } : {}) });
      },
    }),
    runningLowNext: tool({
      description: "Products that aren't low yet but will be soon, the most urgent first.",
      inputSchema: z.object({}),
      execute: async () => {
        trail.push("what runs low next");
        const next = nextToRunLow(facts.products, isLow).filter((p) => !covered(facts, p) && facts.perDay(p) > 0).slice(0, 6);
        return next.length ? next.map(facts.view) : { note: "Nothing else is close to running low." };
      },
    }),
    getQuote: tool({
      description: "What the wholesaler would charge for the quantities you choose, in each product's own unit, rounded up to whole packs, and how many days each would last. Only for looking: `decide` gets its own quote.",
      inputSchema: z.object({ items: z.array(z.object({ product: z.string(), quantity: z.number().positive().describe("In the product's own unit") })).min(1).max(12) }),
      execute: async ({ items }) => {
        if (++quotesAsked > LOOKS.getQuote) return { status: "enough_quotes", hint: "Decide now: it gets its own quote." };
        // Asked for the same thing in several quantities, to compare them, it gets the largest.
        const most = new Map<string, Wanted>();
        for (const i of items) {
          const product = find(i.product);
          if (product && i.quantity > (most.get(product.id)?.quantity ?? 0)) most.set(product.id, { product, quantity: i.quantity });
        }
        const asked = [...most.values()];
        const { wanted, changed } = allowed(asked);
        if (wanted.length === 0) return { status: "nothing_to_quote", changed };
        const quote = await priceOf(wanted);
        const lines = wanted.flatMap(({ product: p }) => {
          const l = lineFor(quote, p);
          if (!l) return [];
          const line = {
            product: p.name,
            quantity: amount(l.quantity, l.unit || p.unit),
            amount: l.amount,
            ...(facts.perDay(p) > 0 ? { daysOfStockAfterThis: tidy((Math.max(0, p.stockQty) + l.quantity) / facts.perDay(p)) } : {}),
            ...(l.note ? { note: l.note } : {}),
          };
          quoted.set(p.id, numbersIn(JSON.stringify(line)));
          return [line];
        });
        const ways = quote.meetsMinimum ? [] : await waysToMinimum(quote, wanted);
        return {
          lines,
          unavailable: quote.unavailable,
          ...(changed.length ? { changed } : {}),
          ...show({ total: quote.total, minimumOrder: quote.minimumOrder, delivery: quote.deliverySlot }),
          ...(quote.meetsMinimum ? {} : { underMinimum: `Too small to order as it is. ${ways.length ? `When you decide, do one of these: ${ways.join("; or ")}.` : "Order more of it."}` }),
        };
      },
    }),
    askWholesaler: tool({
      description: "Ask the wholesaler's order desk a question in words. For prices use getQuote. Never mention the shop's customers.",
      inputSchema: z.object({ question: z.string().min(3).max(300) }),
      execute: async ({ question }) => {
        if (!supplier.ask) return { status: "not_supported", hint: "This wholesaler only takes quotes." };
        // The khata's customers are the shop's business, not the wholesaler's.
        const customers = await store.listCustomers();
        if (findMentions(question, customers, []).some((m) => m.customers.length)) return { status: "not_sent", hint: "The question names a customer. Ask again without the name." };
        trail.push("a question to the wholesaler");
        try {
          return show({ answer: (await supplier.ask(question, shopName)).answer.slice(0, 800) });
        } catch {
          return { status: "no_answer", hint: "The wholesaler didn't answer. Go on without it." };
        }
      },
    }),
    decide: tool({
      description: "Your final answer: every product that ran low, and anything you add, with how much to order (0 to not order it) and why. Quantity 0 for everything means wait.",
      inputSchema: z.object({
        items: z
          .array(
            z.object({
              product: z.string(),
              why: z.string().describe("One short sentence in plain English, for the owner"),
              quantity: z.number().min(0).describe("How much to order, in the product's own unit. 0 only when the shop shouldn't get any."),
              ownerSaidNo: z.boolean().describe("True only when the owner's notes say they don't want this product any more."),
              extraNeeded: z.number().min(0).describe("What the owner's notes say is needed on top of the usual sales, such as a regular's weekly order. 0 when they say nothing."),
            }),
          )
          .min(1)
          .max(15),
      }),
      execute: async ({ items }) => {
        const problems: string[] = [];
        const why = new Map<string, string>();
        const asked: Wanted[] = [];
        const notWanted = new Set<string>();
        /** What the owner's notes ask for more of. */
        const extra = new Set<string>();
        for (const item of items) {
          const p = find(item.product);
          if (!p) problems.push(`The shop has no product called "${item.product}".`);
          else if (!why.has(p.id)) {
            why.set(p.id, item.why.replace(/\s+/g, " ").trim());
            if (item.ownerSaidNo) notWanted.add(p.id);
            if (item.extraNeeded > 0) extra.add(p.id);
            // It adds up badly ("plus Fatima's 30 kg", then orders 25), so the sum is done here.
            if (item.quantity > 0 || item.extraNeeded > 0) asked.push({ product: p, quantity: Math.max(item.quantity, facts.weeksOrder(p) + item.extraNeeded) });
          }
        }
        let { wanted } = allowed(asked);
        const spare = (p: Product) => canWait(p) && !extra.has(p.id);
        if (wanted.every((w) => spare(w.product))) wanted = [];
        const ordering = (p: Product) => wanted.some((w) => w.product.id === p.id);
        for (const p of low) {
          if (!why.has(p.id)) problems.push(`You left out ${p.name}: give a quantity (0 to not order it) and why.`);
          else if (!ordering(p)) {
            const problem = cantLeaveOut(p, notWanted.has(p.id));
            if (problem) problems.push(problem);
          }
          const overlooked = why.has(p.id) && !extra.has(p.id) && !notWanted.has(p.id) && !covered(facts, p) ? overlookedNote(p) : null;
          if (overlooked) problems.push(overlooked);
        }
        // Its wording is never a reason to send a plan back: live, a right plan went back over a
        // sentence and came back wrong. What the records don't say is cut, or put in their words.
        const reasonFor = (p: Product) => {
          const ordered = ordering(p);
          if (ordered && spare(p) && quote) return `${fromRecords(facts, p)} Added to reach the wholesaler's ${quote.minimumOrder} minimum.`;
          // Why it waits is said by the records unless the owner decided it: "only 9 kg is left, so it
          // ran low" was once its reason not to order.
          if (!ordered && !notWanted.has(p.id)) return fromRecords(facts, p);
          // Live, eggs were "to meet the wholesaler's minimum" in an order the rava alone had brought over it.
          const line = quote ? lineFor(quote, p) : undefined;
          const forMinimum = quote && line ? quote.totalPaise - lineAmount(line) < (paiseOf(quote.minimumOrder) ?? 0) : false;
          const own = trimmed(why.get(p.id) ?? "", (reason) => (forMinimum || !/\bminimum\b/i.test(reason)) && isTrue(facts, p, reason, [...general, ...(quoted.get(p.id) ?? [])]));
          return own && (!covered(facts, p) || saysComing(own)) ? own : fromRecords(facts, p);
        };

        let quote: SupplierQuote | null = null;
        if (problems.length === 0 && wanted.length > 0) {
          quote = await priceOf(wanted);
          const kept = withoutSpares(quote, wanted, spare);
          if (kept.length < wanted.length) {
            wanted = kept;
            quote = await priceOf(wanted);
          }
          const got = wanted.filter((w) => lineFor(quote!, w.product));
          if (!quote.quoteId || got.length === 0) problems.push("The wholesaler has none of this. Set those to 0 and say the wholesaler doesn't have it.");
          else if (!quote.meetsMinimum) {
            const ways = await waysToMinimum(quote, got);
            problems.push(
              `This comes to ${quote.total}, under the wholesaler's minimum of ${quote.minimumOrder}, so it can't be ordered. ` +
                (ways.length ? `Do one of these, and keep the rest: ${ways.join("; or ")}.` : "Order more of it."),
            );
          }
          wanted = got;
        }
        if (problems.length) {
          sentBack++;
          // Earlier ones stay: shown only the latest, it fixed one thing by undoing the other.
          review = [...problems, ...review.filter((r) => !problems.includes(r))].slice(0, 5);
          return { status: "sent_back", problems };
        }
        accepted = {
          action: quote ? "order" : "wait",
          quote,
          order: wanted.map(({ product }) => ({ product, why: reasonFor(product) })),
          left: low.filter((p) => !ordering(p)).map((p) => ({ product: p, why: asked.some((a) => a.product.id === p.id) && unavailable.has(p.id) ? "The wholesaler doesn't have it right now." : reasonFor(p) })),
        };
        return { status: "accepted" };
      },
    }),
  };

  const agent = new ToolLoopAgent({
    model,
    instructions: `${RULES}\n\nThe shop is "${shopName}". It is ${indianTime(now)}.`,
    tools,
    // It only ever answers by calling a tool, and stops once a decision passes the checks.
    toolChoice: "required",
    // In the background it can wait out a busy moment at Sarvam (rate limits), which a chat turn can't.
    maxRetries: 5,
    stopWhen: [() => accepted !== null || wholesalerDown, isStepCount(MAX_ROUNDS)],
    // Nobody is waiting for it, so it can think longer than a chat reply does.
    providerOptions: { sarvam: { reasoningEffort: "medium" } },
    telemetry: { functionId: "restock-agent" },
    prepareStep: async ({ steps, messages }) => {
      const used = steps.flatMap((step) => step.toolCalls.map((c) => c.toolName as string));
      const open = (names: Look[]) => names.filter((name) => used.filter((u) => u === name).length < LOOKS[name]);
      const first = open(LOOK_FIRST);
      return { messages: withReview(messages, review), activeTools: first.length ? first : [...open(Object.keys(LOOKS) as Look[]), "decide" as const] };
    },
  });
  const said = low.map((p) => `- ${p.name}: ${amount(p.stockQty, p.unit)} left, alert level ${amount(p.reorderLevel ?? 0, p.unit)}`).join("\n");
  const ask = () => agent.generate({ prompt: `These just ran low:\n${said}\n\nFind out what is needed, then decide.`, abortSignal });
  // Now and then Sarvam loses the thread: it answers in words though it was told to call a tool, or
  // runs on until it is cut off. It gets one fresh start.
  let rounds = 0;
  for (let attempt = 1; attempt <= 2 && !accepted && !wholesalerDown; attempt++) {
    trail.length = 0;
    review = [];
    quotesAsked = 0;
    asksAboutNotes.clear();
    try {
      rounds += (await ask()).steps.length;
    } catch (error) {
      if (attempt === 2 || !ToolChoiceViolationError.isInstance(error)) throw error;
    }
  }

  const done = accepted as Pick<RestockAdvice, "action" | "quote" | "order" | "left"> | null;
  return done && { ...done, trail, rounds, sentBack };
}

const REVIEW = "Your last plan was sent back.";

/**
 * The conversation without the plans that were sent back, and with what was wrong with the latest.
 * Live, seeing its own rejected plan above, Sarvam sent the same one again eight times running.
 */
export function withReview(messages: ModelMessage[], problems: string[]): ModelMessage[] {
  if (problems.length === 0) return messages;
  const kept = messages.flatMap((message): ModelMessage[] => {
    if (message.role === "user") return typeof message.content === "string" && message.content.startsWith(REVIEW) ? [] : [message];
    if (message.role === "assistant" && typeof message.content !== "string") {
      const content = message.content.filter((part) => part.type !== "tool-call" || part.toolName !== "decide");
      return content.some((part) => part.type === "tool-call") ? [{ ...message, content }] : [];
    }
    if (message.role === "tool") {
      const content = message.content.filter((part) => part.type !== "tool-result" || part.toolName !== "decide");
      return content.length ? [{ ...message, content }] : [];
    }
    return [message];
  });
  return [...kept, { role: "user", content: `${REVIEW} What has to change:\n${problems.map((problem) => `- ${problem}`).join("\n")}\nKeep the rest as the tools and the rules say, and call decide again.` }];
}

/** A reason in the records' own words. */
function fromRecords(facts: ShopFacts, p: Product): string {
  if (covered(facts, p)) return `${amount(facts.onTheWay.get(p.id)!, p.unit)} is already on its way.`;
  const days = facts.daysLeft(p);
  if (days === null) return "It hasn't sold in the last 30 days.";
  const sells = `Sells ${tidy(facts.perDay(p))} ${p.unit} a day`;
  return p.stockQty <= 0 ? `${sells}, and none is left.` : `${sells}, so about ${tidy(days)} days are left.`;
}

type Wanted = { product: Product; quantity: number };
/** A quote made in this run, and what it was asked for. */
type Quoted = { quote: SupplierQuote; asked: string };
const lineFor = (quote: SupplierQuote, p: Product) => quote.lines.find((l) => sameName(l.requested ?? l.item, p.name));
const lineAmount = (line: SupplierQuote["lines"][number]) => line.amountPaise ?? paiseOf(line.amount) ?? 0;

/**
 * The order without what can wait, the dearest left out first, unless it is what brings the order to
 * the wholesaler's minimum. Something dearer than the minimum itself is never added just to reach it.
 */
function withoutSpares(quote: SupplierQuote, wanted: Wanted[], spare: (p: Product) => boolean): Wanted[] {
  const minimum = paiseOf(quote.minimumOrder) ?? 0;
  const cost = ({ product }: Wanted) => {
    const line = lineFor(quote, product);
    return line ? lineAmount(line) : 0;
  };
  let kept = wanted;
  let total = wanted.reduce((sum, w) => sum + cost(w), 0);
  for (const w of wanted.filter((w) => spare(w.product)).sort((a, b) => cost(b) - cost(a))) {
    if (total - cost(w) < minimum && cost(w) <= minimum) continue;
    kept = kept.filter((k) => k !== w);
    total -= cost(w);
  }
  return kept;
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Whether the owner may read this reason: short, and with no number, delivery or quantity the records don't have. */
function isTrue(facts: ShopFacts, p: Product, reason: string, shown: number[]): boolean {
  if (reason.length < 8 || reason.length > 140 || /https?:|www\.|usualOrder/i.test(reason)) return false;
  if (/\border(?:ing)?\b[^.,;]*\d/i.test(reason)) return false; // the quantity is next to it, in whole packs
  if (saysComing(reason) && !facts.onTheWay.has(p.id)) return false;
  // "3 days are left, so it will run out before Thursday's delivery", said on a Wednesday.
  if (/\b(?:before|until|till|by the time)\b[^.]*\bdeliver/i.test(reason)) return false;
  // Not usualOrder: what is ordered can be another quantity, and the two would disagree.
  const { product: _name, usualOrder: _usual, ...numbers } = facts.view(p);
  return unsupportedNumbers(reason, [...shown, ...numbersIn(JSON.stringify(numbers))]).length === 0;
}

/** The reason, less the clauses at its end that aren't true. Null when nothing true is left. */
export function trimmed(reason: string, isTrue: (reason: string) => boolean): string | null {
  if (isTrue(reason)) return reason;
  const bare = (text: string) => text.replace(/[\s.,;]+$/, "");
  let left = bare(reason);
  while (left) {
    const joint = [...left.matchAll(/[.;,](?!\d)|\s(?:so|and|but|plus)\s/gi)].at(-1);
    if (!joint) return null;
    left = bare(left.slice(0, joint.index));
    if (isTrue(`${left}.`)) return `${left}.`;
  }
  return null;
}

/** Everything the owner asked Munshi to remember, when there is no search by meaning. */
async function everyFact(store: KhataStore): Promise<string | null> {
  const customers = await store.listCustomers();
  const facts = await Promise.all([store.memories(null).then((m) => m.map((f) => f.fact)), ...customers.map((c) => store.memories(c.id).then((m) => m.map((f) => `(${c.name}) ${f.fact}`)))]);
  return facts.flat().slice(-30).join("\n") || null;
}

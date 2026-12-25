// What the dashboard says about today: how long each product lasts, what is on its way, and the
// slips Munshi leaves for the owner. Worked out from the shop's records, no model.

import { rankProducts } from "@munshi/agents";

const DAY = 86_400_000;
/** An order older than this that never came isn't shown as on its way (as the restock agent counts it). */
const COMING_MS = 7 * DAY;
/** How long the restock agent may think before it is taken to have stopped. */
const THINKING_MS = 10 * 60_000;
/** Something low that lasts longer than this can wait, as the restock agent sees it. */
const CAN_WAIT_DAYS = 14;
/** An account is worth a reminder after this many days without a payment or a purchase. */
const QUIET_DAYS = 7;

export type SaleMovement = { product_id: string; delta: number | string; created_at: string };

/** Sold a day of each product: over the last 7 days, or the last 30 when the week had none. */
export function pacePerDay(movements: SaleMovement[], now: number): Map<string, number> {
  const week = new Map<string, number>();
  const month = new Map<string, number>();
  for (const m of movements) {
    const age = now - Date.parse(m.created_at);
    const sold = -Number(m.delta);
    if (sold <= 0 || age > 30 * DAY) continue;
    month.set(m.product_id, (month.get(m.product_id) ?? 0) + sold);
    if (age <= 7 * DAY) week.set(m.product_id, (week.get(m.product_id) ?? 0) + sold);
  }
  return new Map([...month].map(([id, sold]) => [id, week.has(id) ? week.get(id)! / 7 : sold / 30]));
}

export type ComingOrder = { status: string; created_at: string; lines: { item?: string; requested?: string; quantity?: number }[] | null };

/** How much of each product is on its way from the wholesaler. */
export function comingIn(orders: ComingOrder[], products: { id: string; name: string; aliases: string[] }[], now: number): Map<string, number> {
  const coming = new Map<string, number>();
  for (const order of orders) {
    if (order.status !== "confirmed" || now - Date.parse(order.created_at) > COMING_MS) continue;
    for (const line of order.lines ?? []) {
      const [match] = rankProducts(line.requested ?? line.item ?? "", products, 0.75);
      if (match && line.quantity) coming.set(match.item.id, (coming.get(match.item.id) ?? 0) + Number(line.quantity));
    }
  }
  return coming;
}

export type ShelfItem = {
  id: string;
  name: string;
  aliases: string[];
  unit: string;
  stock: number;
  alertAt: number;
  /** 1 is three times the alert level. */
  fill: number;
  perDay: number;
  /** Null when it isn't selling. */
  daysLeft: number | null;
  coming: number;
};

export type Owing = { id: string; name: string; owedPaise: number; lastPaidAt: string | null; lastCreditAt: string | null };

export type RestockRow = { id: string; status: string; summary: string; payload: { kind?: string; holding?: boolean; productIds?: string[] } | null; amount_paise: number | string | null; created_at: string; expires_at: string };

export type Slip = {
  id: string;
  kind: "thinking" | "ask" | "stock" | "udhaar";
  title: string;
  text: string;
  /** The product to picture. */
  goods?: { name: string; aliases: string[] };
  /** What the button puts in the chat box. Nothing is sent until the owner presses send. */
  ask?: string;
  action?: string;
};

const amount = (n: number) => `${Number(n.toFixed(2))}`;
const rupees = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: paise % 100 ? 2 : 0, minimumFractionDigits: paise % 100 ? 2 : 0 }).format(paise / 100);
export const daysSince = (at: string, now: number) => Math.max(0, Math.floor((now - Date.parse(at)) / DAY));
const days = (n: number) => (n < 1 ? "less than a day" : `about ${Math.round(n)} day${Math.round(n) === 1 ? "" : "s"}`);
const list = (names: string[]) => (names.length < 3 ? names.join(" and ") : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`);

/** "Paid 18 days ago", "Paid today", "Nothing paid yet". */
export function lastPaid(o: Pick<Owing, "lastPaidAt">, now: number): string {
  if (!o.lastPaidAt) return "Nothing paid yet";
  const since = daysSince(o.lastPaidAt, now);
  return since === 0 ? "Paid today" : since === 1 ? "Paid yesterday" : `Paid ${since} days ago`;
}

/** How long something lasts and what is coming, as one sentence for the shelf. */
export function stockSentence(p: ShelfItem): string {
  const sells = p.daysLeft === null ? "Hasn't sold in the last 30 days." : p.stock <= 0 ? `Sells ${amount(Number(p.perDay.toFixed(1)) || p.perDay)} ${p.unit} a day.` : `Sells ${amount(Number(p.perDay.toFixed(1)) || p.perDay)} ${p.unit} a day, so it lasts ${days(p.daysLeft)}.`;
  return `${p.stock <= 0 ? "Sold out. " : ""}${sells}${p.coming > 0 ? ` ${amount(p.coming)} ${p.unit} is on its way.` : ""}`;
}

/** What to order so that a product is back to twice its alert level, and never less than that level. */
export const topUp = (p: Pick<ShelfItem, "stock" | "alertAt">) => Math.max(1, Math.ceil(p.alertAt), Math.ceil(2 * p.alertAt - Math.max(0, p.stock)));

/** The slips on the board, the most pressing first. Empty when nothing needs the owner. */
export function todaySlips({ restock, shelf, owing, now, chatApp = "Telegram" }: { restock: RestockRow[]; shelf: ShelfItem[]; owing: Owing[]; now: number; /** Where Munshi asks the owner. */ chatApp?: string }): Slip[] {
  const slips: Slip[] = [];
  const named = (ids: string[] = []) => shelf.filter((p) => ids.includes(p.id));

  // Newest first, so a question asked again is shown once. One about goods that have since been
  // refilled, or are on their way, no longer needs an answer.
  const asked = new Set<string>();
  const open = (p: ShelfItem) => !asked.has(p.id) && p.stock + p.coming <= p.alertAt;
  for (const row of [...restock].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))) {
    if (row.payload?.kind !== "restock") continue;
    const goods = named(row.payload.productIds);
    const names = list(goods.map((p) => p.name));
    if (row.payload.holding && now - Date.parse(row.created_at) < THINKING_MS) {
      slips.push({ id: row.id, kind: "thinking", title: `Working out ${names || "your restock"}`, text: "Munshi is checking sales, orders on the way and your notes.", goods: goods[0] });
      goods.forEach((p) => asked.add(p.id));
    } else if (row.status === "pending" && Date.parse(row.expires_at) > now && goods.some(open)) {
      const total = Number(row.amount_paise) || 0;
      slips.push({ id: row.id, kind: "ask", title: `${names} order${total ? `, ${rupees(total)}` : ""}`, text: `Munshi asked you on ${chatApp}. Press Haan there and it is ordered.`, goods: goods[0] });
      goods.forEach((p) => asked.add(p.id));
    }
  }

  const short = shelf
    .filter((p) => p.stock <= p.alertAt && !asked.has(p.id) && p.stock + p.coming <= p.alertAt && (p.stock <= 0 || (p.daysLeft !== null && p.daysLeft <= CAN_WAIT_DAYS)))
    .sort((a, b) => (a.stock <= 0 ? -1 : a.daysLeft!) - (b.stock <= 0 ? -1 : b.daysLeft!));
  for (const p of short.slice(0, 3)) {
    slips.push({
      id: `stock-${p.id}`,
      kind: "stock",
      title: p.stock <= 0 ? `${p.name} is sold out` : `${p.name} lasts ${days(p.daysLeft!)}`,
      text: p.stock <= 0 ? "None left on the shelf, and none on its way." : `${amount(p.stock)} ${p.unit} left. None is on its way.`,
      goods: p,
      ask: `${p.name} ${topUp(p)} ${p.unit} mangwao`,
      action: "Order it",
    });
  }

  // The largest accounts that have gone quiet.
  const quiet = owing
    .filter((o) => {
      const last = [o.lastPaidAt, o.lastCreditAt].filter((d): d is string => d !== null).map((d) => daysSince(d, now));
      return last.length > 0 && Math.min(...last) >= QUIET_DAYS;
    })
    .sort((a, b) => b.owedPaise - a.owedPaise);
  for (const o of quiet.slice(0, 2)) {
    slips.push({ id: `udhaar-${o.id}`, kind: "udhaar", title: `${o.name} owes ${rupees(o.owedPaise)}`, text: `${lastPaid(o, now)}.`, ask: `${o.name} ko payment link bhejo`, action: "Send a payment link" });
  }
  return slips;
}

/** Today's sales next to a usual day: the average of the days before it that had any. Null without one. */
export function usualDay(series: number[]): number | null {
  const before = series.slice(0, -1).filter((v) => v > 0);
  return before.length >= 3 ? before.reduce((a, b) => a + b, 0) / before.length : null;
}

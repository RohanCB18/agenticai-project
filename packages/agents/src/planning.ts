import type { Product } from "./store";
import type { QuoteRequestItem } from "./supplier";

// Planning stock for a goal ("weekend aa raha hai, stock tayyar karo"): plain code works out, for
// every product, how fast it has been selling, how much the coming days will take, and how much to
// order so the shelf lasts and still sits above its alert level after. The agent picks the days
// from the owner's words, asks the wholesaler for the plan, and explains each line's reason.

/** Room for a busier day than the average: a weekend sells more than a weekday. */
const BUFFER = 1.2;

export type PlanLine = {
  product: Product;
  /** Average sold a day over the look-back. */
  perDay: number;
  /** What the coming days need, with the buffer and the alert level on top. */
  target: number;
  /** What to order: the target less what's on the shelf. */
  order: number;
  /** One line the owner can follow: "sold 3.1/day, 9 left; 3 days need about 12, plus alert 10". */
  why: string;
};

const round = (n: number, unit: string) => (/^(kg|g|gm|ltr|l|litre|ml)$/i.test(unit.trim()) ? Math.ceil(n * 2) / 2 : Math.ceil(n));
const fmt = (n: number) => Number(n.toFixed(1));

/**
 * The plan for the next `days`: products that won't last through them (and stay above their alert
 * level), most urgent first. `sold` is what each product sold over the last `lookback` days.
 */
export function planStock(products: Product[], sold: Map<string, number>, days: number, lookback = 7): PlanLine[] {
  const lines: PlanLine[] = [];
  for (const product of products) {
    const perDay = (sold.get(product.id) ?? 0) / lookback;
    const alert = product.reorderLevel ?? 0;
    if (perDay === 0 && product.stockQty > alert) continue; // not selling, and not low
    const target = perDay * days * BUFFER + alert;
    const order = round(target - product.stockQty, product.unit);
    if (order <= 0) continue;
    const why =
      perDay > 0
        ? `sold ${fmt(perDay)} ${product.unit}/day last ${lookback} days, ${fmt(product.stockQty)} left; ${days} days need about ${fmt(perDay * days * BUFFER)}, plus alert ${fmt(alert)}`
        : `${fmt(product.stockQty)} ${product.unit} left, at or below its alert level of ${fmt(alert)}`;
    lines.push({ product, perDay, target, order, why });
  }
  // Soonest to run out first.
  const daysLeft = (l: PlanLine) => (l.perDay > 0 ? l.product.stockQty / l.perDay : 0);
  return lines.sort((a, b) => daysLeft(a) - daysLeft(b));
}

export const planItems = (plan: PlanLine[]): QuoteRequestItem[] => plan.map((l) => ({ name: l.product.name, quantity: l.order, unit: l.product.unit }));

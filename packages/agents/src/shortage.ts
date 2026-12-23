import { rankProducts, tooClose } from "./staples";
import type { Product } from "./store";
import { askFor, type QuoteRequestItem, type SupplierAgent, type SupplierQuote } from "./supplier";

// Selling more than the shop has. Live on 22 Dec 2026, "76 kg chawal 4380 mein becha" with 73 kg
// in stock was saved as a sale and left Rice at -3 kg. Now neither the stock, the sale nor the
// udhaar is saved: the owner hears what is left, with the wholesaler's quote to restock.

// Units the owner says, each as a kind and how many of the kind's base unit it is.
const UNITS: [RegExp, string, number][] = [
  [/^(kgs?|kilos?|kilograms?|kilo|किलो|केजी|ಕೆಜಿ|ಕಿಲೋ|கிலோ)$/u, "weight", 1],
  [/^(g|gms?|grams?|ग्राम|ಗ್ರಾಂ|கிராம்)$/u, "weight", 0.001],
  [/^(l|ltrs?|lit(?:re|er)s?|लीटर|ಲೀಟರ್|லிட்டர்)$/u, "volume", 1],
  [/^ml$/u, "volume", 0.001],
  [/^(pkts?|packets?|packs?|pcs?|pieces?|nos|units?|पैकेट|ಪ್ಯಾಕೆಟ್|பாக்கெட்)$/u, "count", 1],
  [/^(bottles?|बोतल|ಬಾಟಲ್)$/u, "bottle", 1],
  [/^(box(?:es)?|डिब्बा|ಬಾಕ್ಸ್)$/u, "box", 1],
];

function unitOf(word: string) {
  const found = UNITS.find(([pattern]) => pattern.test(word.toLowerCase()));
  return found ? { kind: found[1], size: found[2] } : null;
}

/** "76kg chawal, 4,380 mein" → ["76", "kg", "chawal", "4380", "mein"]. */
const tokens = (text: string) =>
  text
    .replace(/(\d),(?=\d)/g, "$1")
    .replace(/(\d)(?=\p{L})/gu, "$1 ")
    .split(/[^\p{L}\p{M}\p{N}.]+/u)
    .map((word) => word.replace(/^\.+|\.+$/g, ""))
    .filter(Boolean);

/**
 * The goods a message names with a quantity, each in its product's own unit: "76 kg chawal" →
 * 76 of Rice. Only quantities said with a unit the product is counted in, so "450 ka chawal"
 * and "2 bag chawal" are left alone, and a name that could be two products is too.
 */
export function quantitiesInWords(text: string, products: Product[]): { product: Product; quantity: number }[] {
  const words = tokens(text);
  const found = new Map<string, { product: Product; quantity: number }>();
  words.forEach((word, i) => {
    if (word.length < 3 || /\d/.test(word) || unitOf(word)) return;
    const matches = rankProducts(word, products, 0.88);
    if (!matches[0] || tooClose(matches)) return;
    const product = matches[0].item;
    const own = unitOf(product.unit);
    if (!own) return;
    // "76 kg chawal", "76 kg ka chawal", or "chawal 76 kg".
    for (const at of [i - 2, i - 3, i + 1]) {
      const quantity = Number(words[at]);
      const unit = words[at + 1] === undefined ? null : unitOf(words[at + 1]!);
      if (!Number.isFinite(quantity) || quantity <= 0 || unit?.kind !== own.kind) continue;
      found.set(product.id, { product, quantity: (quantity * unit.size) / own.size });
      return;
    }
  });
  return [...found.values()];
}

const UNIT_NAMES: Record<string, string> = { "weight 1": "kg", "weight 0.001": "g", "volume 1": "litre", "volume 0.001": "ml", "bottle 1": "bottle", "box 1": "box" };

/**
 * The unit the owner said right after this quantity: "Urad dal 10 kg mangwao", 10 gives "kg". Live,
 * the model left it out, and 10 kg of urad dal was quoted as 10 pieces. Null when the message
 * doesn't say, or says that number with two different units.
 */
export function unitSaid(text: string, quantity: number): string | null {
  const words = tokens(text);
  const said = new Set<string>();
  words.forEach((word, i) => {
    const next = words[i + 1];
    const unit = Number(word) === quantity && next ? unitOf(next) : null;
    if (unit) said.add(UNIT_NAMES[`${unit.kind} ${unit.size}`] ?? (/^(pcs?|pieces?|nos|units?)$/i.test(next!) ? "piece" : "packet"));
  });
  return said.size === 1 ? [...said][0]! : null;
}

/** Asking for more than this many times what is needed, only to reach the wholesaler's minimum, is the owner's call. */
const MAX_STRETCH = 3;

/** What to order: enough for this sale, with twice the alert level left on the shelf after it. */
export const shortageOrder = (product: Product, wanted: number): QuoteRequestItem =>
  askFor(product, Math.ceil(wanted - product.stockQty + 2 * (product.reorderLevel ?? 0)));

/** The wholesaler's quote for it, raised to their minimum order when that takes only a little more. */
export async function quoteForShortage(supplier: SupplierAgent, shopName: string, product: Product, wanted: number): Promise<SupplierQuote> {
  const item = shortageOrder(product, wanted);
  const quote = await supplier.quote([item], shopName);
  const minimumPaise = Number(quote.minimumOrder.replace(/[^\d.]/g, "")) * 100;
  if (quote.meetsMinimum || !(quote.totalPaise > 0) || !(minimumPaise > 0)) return quote;
  const stretch = minimumPaise / quote.totalPaise;
  if (stretch > MAX_STRETCH) return quote;
  const fuller = await supplier.quote([{ ...item, quantity: Math.ceil(item.quantity * stretch) }], shopName);
  return fuller.meetsMinimum ? fuller : quote;
}

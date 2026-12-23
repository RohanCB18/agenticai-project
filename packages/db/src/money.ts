// All money is stored as integer paise (1 rupee = 100 paise) so sums never drift.

export type Paise = number;

export function rupeesToPaise(rupees: number): Paise {
  if (!Number.isFinite(rupees)) throw new Error(`Invalid amount: ${rupees}`);
  return Math.round(rupees * 100);
}

export function paiseToRupees(paise: Paise): number {
  return paise / 100;
}

const inr = (decimals: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: decimals, maximumFractionDigits: decimals });
const whole = inr(0);
const withPaise = inr(2);

/** Formats paise in Indian grouping, with the paise in full if there are any: "₹1,23,456", "₹5,762.40". */
export function formatINR(paise: Paise): string {
  return (Math.round(paise) % 100 === 0 ? whole : withPaise).format(paiseToRupees(paise));
}

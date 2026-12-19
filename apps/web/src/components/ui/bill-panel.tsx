"use client";

// "Interactive Checkout" by kokonutd, from 21st.dev (https://21st.dev/r/kokonutd/interactive-checkout).
// Adapted for Munshi's counter: its cart panel (rows that slide into place and make room for each
// other, a scrolling list over a total that stays put, figures that count to their new value), in
// Munshi's tokens. Its product list and checkout button are left out: the till has its own. Prices
// and quantities can be typed, loose goods have quick weights, and no new packages are needed.

import { AnimatePresence, motion } from "motion/react";
import { Minus, Plus, ScanBarcode, ShoppingCart, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { NumberTicker } from "@/components/ui/motion";
import { rupees } from "@/lib/counter-bill";
import { cn } from "@/lib/utils";

export type BillPanelLine = {
  id: string;
  name: string;
  unit: string;
  quantity: number;
  /** Per unit. Null until someone types it. */
  pricePaise: number | null;
  amountPaise: number;
  /** What one tap of plus or minus changes. */
  step: number;
  /** Quick weights for loose goods, e.g. 0.25, 0.5, 1 kg. */
  quick?: number[];
  warning?: string;
};

export interface BillPanelProps {
  lines: BillPanelLine[];
  totalPaise: number;
  onQuantity: (id: string, quantity: number) => void;
  onPrice: (id: string, pricePaise: number | null) => void;
  onRemove: (id: string) => void;
  className?: string;
}

const amount = (n: number) => Number(n.toFixed(3));
const stepper =
  "grid size-8 place-items-center rounded-lg text-ink transition-colors outline-none hover:bg-accent-soft hover:text-accent focus-visible:ring-2 focus-visible:ring-accent disabled:pointer-events-none disabled:opacity-35";

export function BillPanel({ lines, totalPaise, onQuantity, onPrice, onRemove, className }: BillPanelProps) {
  // The item just scanned goes to the end of the list: bring it into view when the list scrolls.
  const list = useRef<HTMLUListElement>(null);
  const count = useRef(lines.length);
  useEffect(() => {
    if (lines.length > count.current) list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "smooth" });
    count.current = lines.length;
  }, [lines.length]);

  return (
    <div className={cn("flex flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-lift", className)}>
      <h2 className="flex items-center gap-2.5 border-b border-line px-4 py-3.5 font-display text-lg font-semibold">
        <ShoppingCart className="size-[18px] text-accent" aria-hidden />
        Bill
        {lines.length > 0 && (
          <span key={lines.length} className="ml-auto animate-pop rounded-full bg-accent-soft px-2.5 py-0.5 font-sans text-xs font-medium text-accent">
            {lines.length} item{lines.length === 1 ? "" : "s"}
          </span>
        )}
      </h2>

      {lines.length === 0 && (
        <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-sm text-muted">
          <span className="grid size-12 place-items-center rounded-2xl bg-accent-soft text-accent">
            <ScanBarcode className="size-6" />
          </span>
          Scan or tap what the customer is buying.
        </div>
      )}
      {/* On a wide screen a long bill scrolls here, so the total and the pay buttons stay in view. */}
      <ul ref={list} className={cn("relative flex flex-col gap-2 lg:max-h-[46vh] lg:overflow-y-auto", lines.length > 0 && "p-2.5")}>
        <AnimatePresence initial={false} mode="popLayout">
          {lines.map((line) => (
            <motion.li
              key={line.id}
              layout="position"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ opacity: { duration: 0.2 }, scale: { duration: 0.2 }, layout: { type: "spring", stiffness: 420, damping: 36 } }}
              className="flex flex-col gap-2 rounded-xl bg-paper px-3 py-2.5"
            >
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 leading-snug font-medium">{line.name}</span>
                <NumberTicker value={line.amountPaise} kind="inr" format={rupees} duration={0.4} className="font-semibold" />
                <button
                  type="button"
                  className="-mr-1 grid size-8 shrink-0 place-items-center rounded-lg text-muted transition-colors outline-none hover:bg-danger-soft hover:text-danger focus-visible:ring-2 focus-visible:ring-danger"
                  onClick={() => onRemove(line.id)}
                  aria-label={`Remove ${line.name}`}
                  title="Remove"
                >
                  <X className="size-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
                <div className="flex items-center rounded-xl border border-line bg-surface p-0.5">
                  <button
                    type="button"
                    className={stepper}
                    disabled={line.quantity <= line.step}
                    onClick={() => onQuantity(line.id, amount(Math.max(line.step, line.quantity - line.step)))}
                    aria-label={`One less ${line.name}`}
                  >
                    <Minus className="size-4" />
                  </button>
                  <input
                    type="number"
                    inputMode="decimal"
                    min={line.step}
                    step={line.step}
                    value={line.quantity}
                    onChange={(e) => onQuantity(line.id, Number(e.target.value))}
                    className="h-8 w-14 rounded-md bg-transparent text-center font-medium tabular-nums outline-none focus-visible:bg-accent-soft"
                    aria-label={`Quantity of ${line.name} in ${line.unit}`}
                  />
                  <button type="button" className={stepper} onClick={() => onQuantity(line.id, amount(line.quantity + line.step))} aria-label={`One more ${line.name}`}>
                    <Plus className="size-4" />
                  </button>
                </div>
                <label className="flex items-center gap-1 whitespace-nowrap text-muted">
                  × ₹
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step={0.5}
                    value={line.pricePaise === null ? "" : line.pricePaise / 100}
                    placeholder="price"
                    onChange={(e) => onPrice(line.id, e.target.value === "" ? null : Math.round(Number(e.target.value) * 100))}
                    className={cn(
                      "h-9 w-20 rounded-lg border bg-surface px-2 text-right text-ink tabular-nums outline-none focus-visible:border-accent",
                      line.pricePaise ? "border-line" : "border-danger",
                    )}
                    aria-label={`Price of ${line.name} per ${line.unit}`}
                  />
                  / {line.unit}
                </label>
              </div>

              {line.quick && (
                <div className="flex flex-wrap gap-1.5">
                  {line.quick.map((q) => (
                    <button
                      type="button"
                      key={q}
                      aria-pressed={line.quantity === q}
                      className={cn(
                        "rounded-full border px-2.5 py-0.5 text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent",
                        line.quantity === q ? "border-accent bg-accent-soft text-accent" : "border-line bg-surface hover:border-accent/50",
                      )}
                      onClick={() => onQuantity(line.id, q)}
                    >
                      {q} {line.unit}
                    </button>
                  ))}
                </div>
              )}
              {line.warning && <p className="text-xs text-danger">{line.warning}</p>}
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>

      <div className="flex items-baseline justify-between border-t border-dashed border-line bg-accent-soft/30 px-4 py-4">
        <span className="font-medium text-muted">Total</span>
        <NumberTicker value={totalPaise} kind="inr" format={rupees} className="font-display text-3xl font-semibold tracking-tight" />
      </div>
    </div>
  );
}

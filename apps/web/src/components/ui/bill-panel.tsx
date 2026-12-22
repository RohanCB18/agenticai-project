"use client";

// The bill at the counter, as a page of the ledger. Its moving rows and rolling totals began as
// "Interactive Checkout" by kokonutd, from 21st.dev (https://21st.dev/r/kokonutd/interactive-checkout);
// the layout is Munshi's: it fills the height it's given, the list scrolls, and the total and the
// pay buttons (children) never leave the screen.

import { AnimatePresence, motion } from "motion/react";
import { Minus, Plus, X } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { GoodsPicture } from "@/components/ui/goods-picture";
import { NumberTicker } from "@/components/ui/motion";
import { cn } from "@/lib/utils";

export type BillPanelLine = {
  id: string;
  name: string;
  aliases?: string[];
  unit: string;
  quantity: number;
  /** Per unit. Null until someone types it. */
  pricePaise: number | null;
  amountPaise: number;
  /** What one tap of plus or minus changes. */
  step: number;
  /** Quick weights for loose goods, e.g. 0.25, 0.5, 1 kg. Shown on the line last touched. */
  quick?: number[];
  warning?: string;
};

export interface BillPanelProps {
  lines: BillPanelLine[];
  totalPaise: number;
  /** The line last added or changed: it shows its quick weights. */
  activeId?: string | null;
  onQuantity: (id: string, quantity: number) => void;
  onPrice: (id: string, pricePaise: number | null) => void;
  onRemove: (id: string) => void;
  onClear?: () => void;
  /** Under the total: how the customer pays. */
  children?: ReactNode;
  className?: string;
}

const amount = (n: number) => Number(n.toFixed(3));
const step =
  "grid size-7 place-items-center rounded-md text-ink outline-none transition-colors hover:bg-accent hover:text-on-accent focus-visible:ring-2 focus-visible:ring-accent disabled:pointer-events-none disabled:opacity-30";

export function BillPanel({ lines, totalPaise, activeId, onQuantity, onPrice, onRemove, onClear, children, className }: BillPanelProps) {
  // The item just scanned goes to the end of the list: bring it into view.
  const list = useRef<HTMLUListElement>(null);
  const count = useRef(lines.length);
  useEffect(() => {
    if (lines.length > count.current) list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "smooth" });
    count.current = lines.length;
  }, [lines.length]);

  return (
    <div className={cn("flex min-h-0 flex-col bg-surface", className)}>
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-4">
        <h2 className="font-display text-lg font-semibold">Bill</h2>
        {lines.length > 0 && (
          <>
            <span className="text-muted tabular-nums">
              {lines.length} item{lines.length === 1 ? "" : "s"}
            </span>
            {onClear && (
              <button type="button" onClick={onClear} className="ml-auto rounded-md px-2 py-1 text-sm text-muted outline-none hover:bg-danger-soft hover:text-danger focus-visible:ring-2 focus-visible:ring-danger">
                Clear
              </button>
            )}
          </>
        )}
      </div>

      {/* The ledger's double red rule runs the length of the page, with the pictures in its margin. */}
      <ul ref={list} className="ledger-margin relative min-h-0 flex-1 overflow-y-auto overscroll-contain [--margin-at:3.5rem]">
        {lines.length === 0 && <li className="py-10 pr-6 pl-[4.5rem] text-muted">Tap goods or scan a barcode to start a bill.</li>}
        <AnimatePresence initial={false} mode="popLayout">
          {lines.map((line) => (
            <motion.li
              key={line.id}
              layout="position"
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -24, transition: { duration: 0.14 } }}
              transition={{ type: "spring", stiffness: 480, damping: 38 }}
              className="group grid grid-cols-[3.5rem_1fr] items-start border-b border-line/80 py-2 pr-3"
            >
              <GoodsPicture name={line.name} aliases={line.aliases} size={34} className="mx-auto mt-0.5" />
              <div className="min-w-0 pl-3">
                <div className="flex items-baseline gap-2">
                  <span className="min-w-0 flex-1 truncate leading-snug font-medium" title={line.name}>
                    {line.name}
                  </span>
                  <NumberTicker value={line.amountPaise} kind="inr" className="font-semibold" />
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-sm text-muted">
                  <div className="flex items-center rounded-lg bg-paper p-0.5">
                    <button type="button" className={step} disabled={line.quantity <= line.step} onClick={() => onQuantity(line.id, amount(Math.max(line.step, line.quantity - line.step)))} aria-label={`One less ${line.name}`}>
                      <Minus className="size-3.5" />
                    </button>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={line.step}
                      step={line.step}
                      value={line.quantity}
                      onChange={(e) => onQuantity(line.id, Number(e.target.value))}
                      className="h-7 w-11 rounded bg-transparent text-center text-[15px] font-semibold text-ink tabular-nums outline-none [appearance:textfield] focus-visible:bg-surface [&::-webkit-inner-spin-button]:appearance-none"
                      aria-label={`Quantity of ${line.name} in ${line.unit}`}
                    />
                    <button type="button" className={step} onClick={() => onQuantity(line.id, amount(line.quantity + line.step))} aria-label={`One more ${line.name}`}>
                      <Plus className="size-3.5" />
                    </button>
                  </div>
                  <label className="flex min-w-0 items-center whitespace-nowrap">
                    ×&nbsp;₹
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step={0.5}
                      value={line.pricePaise === null ? "" : line.pricePaise / 100}
                      placeholder="price"
                      onChange={(e) => onPrice(line.id, e.target.value === "" ? null : Math.round(Number(e.target.value) * 100))}
                      className={cn(
                        "h-7 min-w-7 max-w-16 rounded-md bg-transparent px-0.5 text-ink [field-sizing:content] tabular-nums outline-none [appearance:textfield] hover:bg-paper focus-visible:bg-paper focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-inner-spin-button]:appearance-none",
                        !line.pricePaise && "bg-danger-soft ring-1 ring-danger",
                      )}
                      aria-label={`Price of ${line.name} per ${line.unit}`}
                    />
                    <span className="truncate">/ {line.unit}</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => onRemove(line.id)}
                    aria-label={`Remove ${line.name}`}
                    title="Remove"
                    className="ml-auto grid size-7 shrink-0 place-items-center rounded-md outline-none hover:bg-danger-soft hover:text-danger focus-visible:ring-2 focus-visible:ring-danger"
                  >
                    <X className="size-4" />
                  </button>
                </div>
                {line.quick && line.id === activeId && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {line.quick.map((q) => (
                      <button
                        type="button"
                        key={q}
                        aria-pressed={line.quantity === q}
                        className={cn(
                          "rounded-md px-2 py-0.5 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent",
                          line.quantity === q ? "bg-accent text-on-accent" : "bg-paper hover:bg-accent-soft",
                        )}
                        onClick={() => onQuantity(line.id, q)}
                      >
                        {q} {line.unit}
                      </button>
                    ))}
                  </div>
                )}
                {line.warning && <p className="mt-1 text-sm leading-snug text-danger">{line.warning}</p>}
              </div>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>

      <div className="shrink-0 border-t border-line px-4 pt-2.5 pb-4">
        <div className="flex items-baseline justify-between">
          <span className="text-muted">Total</span>
          <NumberTicker value={totalPaise} kind="inr" className="font-display text-[34px] leading-none font-bold" />
        </div>
        {children && <div className="mt-3">{children}</div>}
      </div>
    </div>
  );
}

"use client";

// "Product Card" by aadixc0de, from 21st.dev (https://21st.dev/r/aadixc0de/product-card).
// Adapted for Munshi's online store: its stock line (icon + words, never colour alone), its cart
// control whose states share one cell so nothing jumps, and its screen-reader announcement, in
// Munshi's tokens. Photos, ratings, size pickers and compare are left out: a kirana shelf has none.

import { AnimatePresence, motion } from "motion/react";
import { Ban, Check, Minus, Plus, ShoppingCart, TriangleAlert } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";

export type ProductStock = { state: "in-stock" } | { state: "low-stock"; left: string } | { state: "out-of-stock" };

export interface ProductCardProps {
  name: string;
  /** What one tap adds, e.g. "per 500 g". */
  step: string;
  /** The price of one step, already formatted. */
  price: string;
  /** The picture: a photo, or Munshi's emoji tile. */
  media: ReactNode;
  mediaStyle?: CSSProperties;
  stock: ProductStock;
  /** How much is in the cart, in the product's unit. */
  quantity: number;
  /** True when the cart already holds all that's on the shelf. */
  atMost?: boolean;
  onAdd: () => void;
  onLess: () => void;
  className?: string;
}

const spring = { type: "spring", stiffness: 520, damping: 32 } as const;

function StockLine({ stock }: { stock: ProductStock }) {
  if (stock.state === "in-stock")
    return (
      <span className="inline-flex items-center gap-1 text-success">
        <Check aria-hidden className="size-3.5" /> In stock
      </span>
    );
  if (stock.state === "low-stock")
    return (
      <span className="inline-flex items-center gap-1 text-warn">
        <TriangleAlert aria-hidden className="size-3.5" /> Only {stock.left} left
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 text-muted">
      <Ban aria-hidden className="size-3.5" /> Sold out
    </span>
  );
}

export function ProductCard({ name, step, price, media, mediaStyle, stock, quantity, atMost, onAdd, onLess, className }: ProductCardProps) {
  const soldOut = stock.state === "out-of-stock";
  const inCart = quantity > 0;

  return (
    <article
      data-slot="product-card"
      className={cn(
        "group flex flex-col rounded-2xl border border-line bg-surface p-2.5 shadow-card transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:shadow-lift",
        inCart && "border-accent/50",
        className,
      )}
    >
      <div className="relative grid aspect-square place-items-center overflow-hidden rounded-xl" style={mediaStyle}>
        <span className={cn("transition-transform duration-300 group-hover:scale-110", soldOut && "opacity-40 grayscale")}>{media}</span>
        <AnimatePresence>
          {inCart && (
            <motion.span
              key="count"
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.4, opacity: 0 }}
              transition={spring}
              className="absolute top-1.5 right-1.5 grid min-w-6 place-items-center rounded-full bg-accent px-1.5 py-0.5 text-xs font-bold text-on-accent tabular-nums shadow-glow"
              aria-hidden
            >
              {quantity}
            </motion.span>
          )}
        </AnimatePresence>
      </div>

      <p className="mt-2 text-[0.75rem] leading-4">
        <StockLine stock={stock} />
      </p>
      <h3 className="mt-1 line-clamp-2 min-h-[2.5rem] text-sm leading-tight font-medium">{name}</h3>
      <p className="mt-0.5 flex items-baseline justify-between gap-2 text-xs text-muted">
        <span>{step}</span>
        <span className="text-[0.9375rem] font-semibold text-ink tabular-nums">{price}</span>
      </p>

      {/* The add button and the stepper share one cell and crossfade, so the card never changes height. */}
      <div className="mt-2.5 grid">
        <button
          type="button"
          onClick={onAdd}
          disabled={soldOut}
          aria-hidden={inCart}
          tabIndex={inCart ? -1 : 0}
          aria-label={`Add ${name}`}
          className={cn(
            "col-start-1 row-start-1 inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border-2 text-sm font-bold transition-[opacity,scale,filter,background-color,color] duration-150 motion-reduce:transition-none pointer-coarse:h-10",
            soldOut ? "border-line text-muted" : "border-accent text-accent hover:bg-accent hover:text-on-accent active:scale-95",
            inCart ? "pointer-events-none scale-95 opacity-0 blur-[2px]" : "scale-100 opacity-100",
          )}
        >
          {soldOut ? (
            "Sold out"
          ) : (
            <>
              <ShoppingCart aria-hidden className="size-4" /> Add
            </>
          )}
        </button>
        <div
          aria-hidden={!inCart}
          className={cn(
            "col-start-1 row-start-1 flex h-9 items-center justify-between rounded-xl bg-accent text-on-accent shadow-glow transition-[opacity,scale,filter] duration-150 motion-reduce:transition-none pointer-coarse:h-10",
            inCart ? "scale-100 opacity-100" : "pointer-events-none scale-95 opacity-0 blur-[2px]",
          )}
        >
          <button type="button" onClick={onLess} tabIndex={inCart ? 0 : -1} aria-label={`One less ${name}`} className="grid h-full w-9 place-items-center rounded-l-xl active:scale-90">
            <Minus className="size-4" />
          </button>
          <span className="inline-flex items-center gap-1 text-sm font-bold whitespace-nowrap tabular-nums">
            <Check aria-hidden className="size-3.5" />
            <motion.span key={quantity} initial={{ y: -6, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={spring}>
              {quantity}
            </motion.span>
          </span>
          <button
            type="button"
            onClick={onAdd}
            disabled={atMost}
            tabIndex={inCart ? 0 : -1}
            aria-label={`One more ${name}`}
            className="grid h-full w-9 place-items-center rounded-r-xl active:scale-90 disabled:opacity-40"
          >
            <Plus className="size-4" />
          </button>
        </div>
      </div>
      <span role="status" className="sr-only">
        {inCart ? `${quantity} of ${name} in your cart` : ""}
      </span>
    </article>
  );
}

export default ProductCard;

"use client";

// "Order Tracking" by emiralbayrak038, from 21st.dev (https://21st.dev/r/emiralbayrak038/order-tracking).
// Adapted for Munshi's online store, in Munshi's tokens: the order number to copy, the status
// chip, the items beside the expected time, and the line that fills down to a pulsing current
// step. Its courier card and "simulate next step" are left out: Munshi has no courier to show,
// and every step here comes from the order itself (lib/order-tracking.ts).

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, Copy } from "lucide-react";
import { GoodsPicture } from "@/components/ui/goods-picture";
import { cn } from "@/lib/utils";

export type TrackingStep = { label: string; detail: string; time: string };

export interface OrderTrackingProps {
  orderNumber: string;
  placedOn: string;
  total: string;
  products: { name: string }[];
  steps: TrackingStep[];
  /** The step under way; those before it are done. */
  current: number;
  /** False when nothing is moving any more, so the current step doesn't pulse. */
  live: boolean;
  status: { label: string; tone: "accent" | "success" | "warn" };
  eta: { label: string; value: string } | null;
  className?: string;
}

const TONES = { accent: "bg-accent-soft text-accent", success: "bg-success-soft text-success", warn: "bg-warn-soft text-warn" };

export function OrderTracking({ orderNumber, placedOn, total, products, steps, current, live, status, eta, className }: OrderTrackingProps) {
  const reduce = useReducedMotion();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1400);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(orderNumber);
      setCopied(true);
    } catch {
      // The browser blocked the clipboard: the number is on screen to read out.
    }
  }

  return (
    <div className={cn("rounded-3xl border border-line bg-surface p-5 shadow-card", className)}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1">
            <h2 className="font-semibold tracking-tight whitespace-nowrap">Order #{orderNumber}</h2>
            <button
              type="button"
              onClick={copy}
              aria-label={copied ? "Order number copied" : "Copy order number"}
              className="grid size-8 place-items-center rounded-lg text-muted transition-colors outline-none hover:bg-accent-soft hover:text-accent focus-visible:ring-2 focus-visible:ring-accent"
            >
              {copied ? <Check className="size-4 animate-pop text-success" /> : <Copy className="size-4" />}
            </button>
          </div>
          <p className="text-xs text-muted">{placedOn}</p>
        </div>
        <span className={cn("flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium", TONES[status.tone])} role="status">
          <span className="relative flex size-1.5">
            {live && <span className="absolute inset-0 animate-ping rounded-full bg-current opacity-60 motion-reduce:hidden" />}
            <span className="relative size-1.5 rounded-full bg-current" />
          </span>
          {status.label}
        </span>
      </div>

      <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl bg-paper p-2.5">
        <div className="flex items-center gap-2.5">
          <div className="flex -space-x-2.5" aria-hidden>
            {products.slice(0, 3).map((p, i) => (
              <span
                key={`${p.name}-${i}`}
                title={p.name}
                style={{ zIndex: 3 - i }}
                className="relative grid size-10 place-items-center rounded-xl bg-accent-soft text-lg ring-2 ring-paper"
              >
                <GoodsPicture name={p.name} size={28} />
              </span>
            ))}
          </div>
          <div>
            <p className="text-sm font-medium whitespace-nowrap">
              {products.length} item{products.length === 1 ? "" : "s"}
            </p>
            <p className="text-xs text-muted tabular-nums">{total}</p>
          </div>
        </div>
        {eta && (
          <div className="text-right">
            <p className="text-xs text-muted">{eta.label}</p>
            <AnimatePresence mode="wait" initial={false}>
              <motion.p
                key={eta.value}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18 }}
                className="font-semibold tracking-tight tabular-nums"
              >
                {eta.value}
              </motion.p>
            </AnimatePresence>
          </div>
        )}
      </div>

      <ol className="mt-4" aria-label="Order progress">
        {steps.map((step, i) => {
          const done = i < current;
          const now = i === current;
          return (
            <li key={step.label} aria-current={now ? "step" : undefined} className="relative flex items-start gap-3 pb-4 last:pb-0">
              {/* Each step draws the line down to the next, so it fits however tall the text is. */}
              {i < steps.length - 1 && (
                <span aria-hidden className="absolute top-6 bottom-0 left-[11px] w-0.5 bg-line">
                  {done && (
                    <motion.span
                      className="block h-full origin-top bg-success"
                      initial={reduce ? false : { scaleY: 0 }}
                      animate={{ scaleY: 1 }}
                      transition={{ duration: 0.35, delay: 0.25 + i * 0.3 }}
                    />
                  )}
                </span>
              )}
              <span className="relative grid size-6 shrink-0 place-items-center">
                {now && live && !reduce && (
                  <motion.span
                    className="absolute inset-0 rounded-full bg-accent/35"
                    animate={{ scale: [1, 1.9], opacity: [0.7, 0] }}
                    transition={{ duration: 1.6, repeat: Infinity, ease: "easeOut" }}
                  />
                )}
                <motion.span
                  initial={reduce ? false : { scale: 0.5 }}
                  animate={{ scale: done || now ? 1 : 0.65 }}
                  transition={{ type: "spring", stiffness: 500, damping: 24, delay: 0.1 + i * 0.3 }}
                  className={cn(
                    "relative grid size-6 place-items-center rounded-full border-2",
                    done ? "border-success bg-success" : now ? "border-accent bg-surface" : "border-line bg-surface",
                  )}
                >
                  {done && <Check className="size-3 text-surface" strokeWidth={3.5} />}
                  {now && <span className="size-2 rounded-full bg-accent" />}
                </motion.span>
              </span>
              <div className="min-w-0 flex-1 pt-0.5">
                <p className={cn("text-sm leading-tight font-medium", !done && !now && "text-muted")}>{step.label}</p>
                <p className="mt-0.5 text-xs leading-snug text-muted">{step.detail}</p>
              </div>
              {step.time && <span className="shrink-0 pt-1 text-right text-xs text-muted tabular-nums">{step.time}</span>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

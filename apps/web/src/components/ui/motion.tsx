"use client";

// Munshi's motion pieces, in the spirit of 21st.dev / Magic UI: rolling figures, scroll reveals,
// staggered lists, a card spotlight that follows the pointer, and a confetti burst.

import NumberFlow from "@number-flow/react";
import { motion, useReducedMotion } from "motion/react";
import { type ReactNode, useMemo } from "react";
import { cn } from "@/lib/utils";

/** ₹450, but ₹450.50: paise are written in full or not at all. */
const inr = (paise: number) => ({ style: "currency", currency: "INR", minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 }) as const;

/**
 * A figure whose digits roll to the new value when it changes (NumberFlow, MIT). `inr` takes paise
 * and shows rupees. The first paint already shows the right figure.
 */
export function NumberTicker({ value, kind = "number", className }: { value: number; kind?: "inr" | "number"; className?: string }) {
  return <NumberFlow value={kind === "inr" ? value / 100 : value} locales="en-IN" format={kind === "inr" ? inr(value) : { maximumFractionDigits: 0 }} className={cn("tabular-nums", className)} />;
}

/** A plain block. It once blurred its children in on scroll, which kept people waiting for goods. */
export function Reveal({ children, className }: { children: ReactNode; delay?: number; y?: number; className?: string }) {
  return <div className={className}>{children}</div>;
}

/** A list. It once let its items in one at a time, which made every page feel slow. */
export function Stagger({ children, className, as: Tag = "div" }: { children: ReactNode; className?: string; as?: "div" | "ul" }) {
  return <Tag className={className}>{children}</Tag>;
}

export function StaggerItem({ children, className, as: Tag = "div" }: { children: ReactNode; className?: string; as?: "div" | "li" }) {
  return <Tag className={className}>{children}</Tag>;
}

/** Enters each page with a short fade and lift (used by route templates). */
export function PageTransition({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.div className={className} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.18 }}>
      {children}
    </motion.div>
  );
}

const CONFETTI = ["#6b5fca", "#4393e1", "#23ba7d", "#f5b83d", "#ef6f9c", "#9690f1"];

/** A short burst of confetti from the middle of its box, for a payment that went through. */
export function Confetti({ pieces = 36, className }: { pieces?: number; className?: string }) {
  const reduce = useReducedMotion();
  // Fixed per mount: each piece's direction, spin and colour.
  const bits = useMemo(
    () =>
      Array.from({ length: pieces }, (_, i) => {
        const angle = (i / pieces) * Math.PI * 2 + ((i * 7919) % 100) / 160;
        const distance = 90 + ((i * 104729) % 120);
        return { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance - 40, rotate: ((i * 37) % 360) - 180, color: CONFETTI[i % CONFETTI.length], round: i % 3 === 0 };
      }),
    [pieces],
  );
  if (reduce) return null;
  return (
    <div aria-hidden className={cn("pointer-events-none absolute inset-0 flex items-center justify-center overflow-visible", className)}>
      {bits.map((b, i) => (
        <motion.span
          key={i}
          className={cn("absolute size-2", b.round ? "rounded-full" : "rounded-[2px]")}
          style={{ background: b.color }}
          initial={{ x: 0, y: 0, opacity: 1, scale: 0.4, rotate: 0 }}
          animate={{ x: b.x, y: [0, b.y, b.y + 120], opacity: [1, 1, 0], scale: 1, rotate: b.rotate }}
          transition={{ duration: 1.4, ease: [0.2, 0.7, 0.4, 1], times: [0, 0.45, 1] }}
        />
      ))}
    </div>
  );
}

/** Five bars that rise and fall, for "listening". */
export function Waveform({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("flex h-4 items-center gap-0.5", className)}>
      {[0, 120, 240, 120, 0].map((d, i) => (
        <span key={i} className="h-full w-0.5 animate-wave rounded-full bg-current" style={{ animationDelay: `${d + i * 40}ms` }} />
      ))}
    </span>
  );
}

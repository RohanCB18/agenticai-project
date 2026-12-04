"use client";

// Munshi's motion pieces, in the spirit of 21st.dev / Magic UI: a number ticker, scroll reveals,
// staggered lists, a card spotlight that follows the pointer, and a confetti burst.

import { animate, motion, useInView, useReducedMotion, type Variants } from "motion/react";
import { type ComponentProps, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { cn } from "@/lib/utils";

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 0 });
const inrWhole = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const whole = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

/**
 * Counts up to a value when it scrolls into view, and from the old value to the new one when it changes.
 * `inr` takes paise and shows rupees, like formatINR; `number` shows a whole number.
 */
export function NumberTicker({
  value,
  kind = "number",
  duration = 1.1,
  format,
  className,
}: {
  value: number;
  kind?: "inr" | "number";
  duration?: number;
  /** How the final figure is written (client callers only), e.g. the counter's own rupees(). */
  format?: (v: number) => string;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: "-40px" });
  const reduce = useReducedMotion();
  const shown = useRef<number | null>(null);
  const final = (v: number) => (format ? format(v) : kind === "inr" ? inr.format(v / 100) : whole.format(v));
  const during = (v: number) => (kind === "inr" ? inrWhole.format(v / 100) : whole.format(v));

  // Before the first paint, start from zero, so the count-up doesn't flash the final figure first.
  useLayoutEffect(() => {
    if (reduce || shown.current !== null || !ref.current) return;
    ref.current.textContent = during(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el || !inView) return;
    if (reduce) {
      el.textContent = final(value);
      shown.current = value;
      return;
    }
    const from = shown.current ?? 0;
    const controls = animate(from, value, {
      duration: shown.current === null ? duration : 0.45,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => {
        el.textContent = during(v);
      },
      onComplete: () => {
        el.textContent = final(value);
      },
    });
    shown.current = value;
    return () => controls.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, inView, reduce]);

  return (
    <span ref={ref} className={cn("tabular-nums", className)}>
      {final(value)}
    </span>
  );
}

/** Fades and lifts its children into place the first time they scroll into view. */
export function Reveal({ children, delay = 0, y = 18, className }: { children: ReactNode; delay?: number; y?: number; className?: string }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y, filter: "blur(6px)" }}
      whileInView={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      viewport={{ once: true, margin: "-60px" }}
      transition={{ duration: 0.6, delay, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.div>
  );
}

const list: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.06, delayChildren: 0.05 } } };
const item: Variants = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 380, damping: 30 } },
};

/** A list whose items come in one after another. */
export function Stagger({ children, className, as = "div" }: { children: ReactNode; className?: string; as?: "div" | "ul" }) {
  const Tag = as === "ul" ? motion.ul : motion.div;
  return (
    <Tag className={className} variants={list} initial="hidden" whileInView="show" viewport={{ once: true, margin: "-40px" }}>
      {children}
    </Tag>
  );
}

export function StaggerItem({ children, className, as = "div", ...rest }: { children: ReactNode; className?: string; as?: "div" | "li" } & Omit<ComponentProps<"div">, "children" | "className" | "ref" | "onDrag" | "onDragStart" | "onDragEnd" | "onAnimationStart">) {
  const Tag = as === "li" ? motion.li : motion.div;
  return (
    <Tag className={className} variants={item} {...(rest as object)}>
      {children}
    </Tag>
  );
}

/** Mounted once: moves the glow of any `.spotlight` card under the pointer. No per-card code. */
export function SpotlightTracker() {
  useEffect(() => {
    let last: HTMLElement | null = null;
    const move = (e: PointerEvent) => {
      const card = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(".spotlight") ?? null;
      if (card !== last) last = card;
      if (!card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty("--sx", `${e.clientX - r.left}px`);
      card.style.setProperty("--sy", `${e.clientY - r.top}px`);
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => window.removeEventListener("pointermove", move);
  }, []);
  return null;
}

/** Enters each page with a short fade and lift (used by route templates). */
export function PageTransition({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.div className={className} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}>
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

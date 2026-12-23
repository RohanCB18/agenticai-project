// "Chat Messages" by Nexus UI on 21st.dev (https://21st.dev, component 20129), adapted for Munshi: the owner
// writes in blue ink, Munshi answers on white paper, and only messages that just arrived move.
"use client";

import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type From = "owner" | "munshi";

function MunshiMark() {
  return (
    <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-lg bg-marigold text-base font-bold text-bahi-deep">
      म
    </span>
  );
}

/** One turn: Munshi's has its mark beside the bubbles, cards and receipts; the owner's sits on the right. */
export function MessageRow({ from, arriving, children }: { from: From; arriving: boolean; children: ReactNode }) {
  const reduce = useReducedMotion();
  const owner = from === "owner";
  return (
    <motion.div
      initial={arriving && !reduce ? { opacity: 0, scale: 0.96, x: owner ? 20 : -12 } : false}
      animate={{ opacity: 1, scale: 1, x: 0 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      className={cn("flex w-full", owner ? "origin-bottom-right justify-end" : "origin-top-left gap-3")}
    >
      {!owner && <MunshiMark />}
      <div className={cn("flex min-w-0 flex-1 flex-col gap-2", owner ? "items-end" : "items-start [&>*]:max-w-full")}>{children}</div>
    </motion.div>
  );
}

export function MessageBubble({ from, children }: { from: From; children: ReactNode }) {
  return (
    <p
      className={cn(
        "w-fit max-w-[88%]! rounded-2xl px-4 py-2.5 leading-relaxed break-words whitespace-pre-wrap",
        from === "owner" ? "rounded-br-md bg-accent text-on-accent" : "rounded-tl-md border border-line bg-surface",
      )}
    >
      {children}
    </p>
  );
}

/** Munshi has the message and is working on it. */
export function TypingIndicator() {
  const reduce = useReducedMotion();
  return (
    <motion.div role="status" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.12 } }} className="flex items-center gap-3">
      <MunshiMark />
      <span className="flex h-11 items-center gap-1.5 rounded-2xl rounded-tl-md border border-line bg-surface px-4">
        {[0, 1, 2].map((i) => (
          <motion.span
            key={i}
            className="size-2 rounded-full bg-accent"
            animate={reduce ? { opacity: 0.6 } : { opacity: [0.35, 1, 0.35], y: [0, -4, 0] }}
            transition={reduce ? undefined : { duration: 0.8, repeat: Infinity, delay: i * 0.15, ease: "easeInOut" }}
          />
        ))}
      </span>
      <span className="sr-only">Munshi is writing…</span>
    </motion.div>
  );
}

"use client";

// Who owes the shop, as a page of the khata. The ink behind each name is their share of the largest
// account; a payment that comes in while the page is open is marked, and the account's ink shrinks.

import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { useState } from "react";
import { NumberTicker } from "@/components/ui/motion";
import { AskButton } from "./ask-button";

export type UdhaarRow = { id: string; name: string; owedPaise: number; /** "Paid 18 days ago" */ paid: string };

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => [...w][0] ?? "")
    .slice(0, 2)
    .join("")
    .toUpperCase();

function Row({ row, most }: { row: UdhaarRow; most: number }) {
  const [seen, setSeen] = useState(row.owedPaise);
  const [change, setChange] = useState<{ paid: boolean; times: number } | null>(null);
  if (seen !== row.owedPaise) {
    setSeen(row.owedPaise);
    setChange({ paid: row.owedPaise < seen, times: (change?.times ?? 0) + 1 });
  }
  return (
    <AskButton
      ask={`${row.name} ko payment link bhejo`}
      label={`Ask Munshi to send ${row.name} a payment link`}
      className="group relative grid h-[54px] w-full grid-cols-[3.75rem_1fr_auto] items-center pr-5 text-left outline-none focus-visible:bg-accent-soft"
    >
      <motion.span
        aria-hidden
        className="absolute inset-y-[5px] left-[3.75rem] rounded-r-lg bg-bahi/[0.09] transition-colors group-hover:bg-accent-soft"
        initial={{ width: 0 }}
        animate={{ width: `calc(${Math.max(3, (row.owedPaise / most) * 100)}% - ${(row.owedPaise / most) * 3.75}rem)` }}
        transition={{ type: "spring", stiffness: 90, damping: 18 }}
      />
      {change && (
        <motion.span key={change.times} aria-hidden className={`absolute inset-0 ${change.paid ? "bg-success-soft" : "bg-warn-soft"}`} initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ duration: 2.4, ease: "easeIn" }} />
      )}
      <span className="relative text-center font-semibold text-bahi">{initials(row.name)}</span>
      <span className="relative min-w-0 pl-3">
        <span className="block truncate leading-tight font-medium">{row.name}</span>
        <span className="block truncate text-sm leading-tight text-muted">{row.paid}</span>
      </span>
      <span className="relative grid justify-items-end">
        <NumberTicker value={row.owedPaise} kind="inr" className="col-start-1 row-start-1 font-semibold transition-opacity group-hover:opacity-0 group-focus-visible:opacity-0" />
        <span className="col-start-1 row-start-1 translate-x-2 self-center font-medium text-accent opacity-0 transition-[opacity,translate] group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100">Send link</span>
      </span>
    </AskButton>
  );
}

export function UdhaarList({ rows, shown = 6 }: { rows: UdhaarRow[]; shown?: number }) {
  const [all, setAll] = useState(false);
  const total = rows.reduce((sum, r) => sum + r.owedPaise, 0);
  const most = Math.max(1, ...rows.map((r) => r.owedPaise));
  return (
    <MotionConfig reducedMotion="user">
      <section className="overflow-hidden rounded-2xl bg-surface" aria-label="Who owes you">
        <div className="border-b border-line px-5 pt-3 pb-3">
          <h2 className="text-[15px] text-muted">
            Udhaar to collect{rows.length > 0 && ` from ${rows.length} customer${rows.length === 1 ? "" : "s"}`}
          </h2>
          <NumberTicker value={total} kind="inr" className="font-display text-[40px] leading-none font-bold text-bahi" />
        </div>
        {rows.length > 0 ? (
          <ul className="ledger-margin">
            <AnimatePresence initial={false}>
              {rows.slice(0, all ? undefined : shown).map((r) => (
                // An account that is paid off slides out of the list.
                <motion.li key={r.id} layout exit={{ x: 80, opacity: 0 }} transition={{ type: "spring", stiffness: 420, damping: 38 }} className="border-b border-line/80 last:border-0">
                  <Row row={r} most={most} />
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        ) : (
          <p className="px-5 py-5 text-muted">Nobody owes you anything. Say &ldquo;Ramesh ne 450 ka saaman liya&rdquo; to add an entry.</p>
        )}
        {rows.length > shown && (
          <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="h-11 w-full border-t border-line text-[15px] font-medium text-accent outline-none hover:bg-accent-soft/60 focus-visible:bg-accent-soft">
            {all ? "Show fewer" : `Show all ${rows.length}`}
          </button>
        )}
      </section>
    </MotionConfig>
  );
}

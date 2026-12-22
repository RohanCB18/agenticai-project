"use client";

// Munshi's one-line explanation, acted out: someone says something the way they'd say it to a
// helper, and it is written into the khata.

import NumberFlow from "@number-flow/react";
import { AnimatePresence, motion, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { Waveform } from "@/components/ui/motion";
import { cn } from "@/lib/utils";

type Entry = { said: string; name: string; note: string; rupees: number };

/** Positive is udhaar given, negative is money that came in. */
const ENTRIES: Entry[] = [
  { said: "Ramesh ne 450 ka saaman liya", name: "Ramesh", note: "goods on credit", rupees: 450 },
  { said: "ಫಾತಿಮಾ 200 ರೂಪಾಯಿ ಕೊಟ್ಟರು", name: "ಫಾತಿಮಾ", note: "paid in cash", rupees: -200 },
  { said: "लक्ष्मी ने 120 का चावल लिया", name: "लक्ष्मी", note: "rice, on credit", rupees: 120 },
  { said: "Mohan paid 500 on UPI", name: "Mohan", note: "paid by UPI", rupees: -500 },
  { said: "முருகன் 300 கடன்", name: "முருகன்", note: "goods on credit", rupees: 300 },
  { said: "Suresh ka 80 likh do", name: "Suresh", note: "goods on credit", rupees: 80 },
];
const OPENING = 4250;
const SHOWN = 4;
const INR = { style: "currency", currency: "INR", maximumFractionDigits: 0 } as const;

type Row = Entry & { id: number };
const FIRST: Row[] = ENTRIES.slice(3, 6).map((e, i) => ({ ...e, id: i - 3 }));

export function LiveLedger({ className }: { className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const inView = useInView(box, { margin: "-40px" });
  const reduce = useReducedMotion();
  const [turn, setTurn] = useState(0);
  const [written, setWritten] = useState(false);
  const [rows, setRows] = useState<Row[]>(FIRST);
  const [total, setTotal] = useState(OPENING);
  const entry = ENTRIES[turn % ENTRIES.length]!;

  // Heard for a moment, then written down, then the next person speaks.
  useEffect(() => {
    if (!inView || reduce) return;
    const timer = window.setTimeout(
      () => {
        if (written) {
          setWritten(false);
          setTurn((t) => t + 1);
          return;
        }
        setRows((current) => [...current, { ...entry, id: turn }].slice(-SHOWN));
        setTotal((t) => t + entry.rupees);
        setWritten(true);
      },
      written ? 1500 : 1700,
    );
    return () => window.clearTimeout(timer);
  }, [inView, reduce, written, entry, turn]);

  return (
    <div ref={box} className={cn("w-full max-w-[460px]", className)}>
      <div className="mb-3 flex h-12 items-center" aria-hidden>
        <AnimatePresence mode="wait" initial={false}>
          <motion.p
            key={turn}
            initial={{ opacity: 0, x: -16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, y: 14, transition: { duration: 0.18 } }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            className="flex max-w-full items-center gap-3 rounded-2xl rounded-bl-sm bg-marigold px-4 py-2.5 text-lg leading-tight font-medium text-bahi-deep"
          >
            <Waveform className={cn("shrink-0", written && "opacity-40")} />
            <span className="truncate">{entry.said}</span>
          </motion.p>
        </AnimatePresence>
      </div>

      <div className="overflow-hidden rounded-2xl bg-white text-ink shadow-[0_24px_60px_-20px_rgb(0_0_0/0.55)]">
        <div className="flex items-baseline justify-between border-b border-line px-5 py-3">
          <span className="text-muted">To collect</span>
          <NumberFlow value={total} locales="en-IN" format={INR} className="font-display text-3xl leading-none font-bold text-bahi tabular-nums" />
        </div>
        <ul className="ledger-margin relative h-48 overflow-hidden [--margin-at:1.75rem]" aria-label="Entries in the khata">
          <AnimatePresence initial={false} mode="popLayout">
            {rows.map((r) => (
              <motion.li
                key={r.id}
                layout="position"
                initial={{ clipPath: "inset(0 100% 0 0)" }}
                animate={{ clipPath: "inset(0 0% 0 0)" }}
                exit={{ opacity: 0, transition: { duration: 0.12 } }}
                transition={{ clipPath: { duration: 0.75, ease: [0.4, 0, 0.3, 1] }, layout: { type: "spring", stiffness: 380, damping: 36 } }}
                className="flex h-12 items-center gap-3 border-b border-line/80 pr-5 pl-11"
              >
                <span className="font-semibold">{r.name}</span>
                <span className="min-w-0 flex-1 truncate text-muted">{r.note}</span>
                <span className={cn("font-semibold tabular-nums", r.rupees < 0 && "text-success")}>
                  {r.rupees < 0 ? "−" : ""}₹{Math.abs(r.rupees)}
                </span>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      </div>
    </div>
  );
}

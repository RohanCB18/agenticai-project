"use client";

import { AnimatePresence, motion, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { Check, Mic } from "lucide-react";
import { Waveform } from "@/components/ui/motion";
import { cn } from "@/lib/utils";

type Bubble =
  | { from: "owner"; text: string; voice?: boolean }
  | { from: "munshi"; text: string; ask?: boolean }
  | { from: "receipt"; text: string };

// Three short conversations, played in turn: udhaar by voice, a restock with one "haan", a balance in Kannada.
const SCRIPTS: Bubble[][] = [
  [
    { from: "owner", text: "Ramesh ne 450 ka saaman liya", voice: true },
    { from: "munshi", text: "Likh diya. Ramesh ko ab ₹1,250 dene hain." },
    { from: "receipt", text: "₹450 udhaar · Ramesh" },
  ],
  [
    { from: "munshi", text: "Toor dal khatam hone wala hai. Sharma Traders: 10 kg, ₹1,140. Order karun?", ask: true },
    { from: "owner", text: "haan" },
    { from: "receipt", text: "Ordered and paid · kal 11 baje aayega" },
  ],
  [
    { from: "owner", text: "ಫಾತಿಮಾ ಎಷ್ಟು ಬಾಕಿ ಇದೆ?", voice: true },
    { from: "munshi", text: "ಫಾತಿಮಾ ₹300 ಕೊಡಬೇಕು." },
    { from: "receipt", text: "Balance checked · Fatima" },
  ],
];

/** A phone that plays Munshi conversations on a loop while it is on screen. */
export function LiveDemo() {
  const box = useRef<HTMLDivElement>(null);
  const inView = useInView(box, { margin: "-80px" });
  const reduce = useReducedMotion();
  const [script, setScript] = useState(0);
  const [shown, setShown] = useState(reduce ? 3 : 0);

  useEffect(() => {
    if (!inView || reduce) return;
    const bubbles = SCRIPTS[script]!;
    if (shown >= bubbles.length) {
      const t = window.setTimeout(() => {
        setShown(0);
        setScript((s) => (s + 1) % SCRIPTS.length);
      }, 2600);
      return () => window.clearTimeout(t);
    }
    const next = bubbles[shown]!;
    // Munshi "types" before it speaks; the owner's lines just arrive.
    const wait = next.from === "munshi" ? 900 : next.from === "receipt" ? 500 : 700;
    const t = window.setTimeout(() => {
      setShown((n) => n + 1);
    }, wait + (shown === 0 ? 400 : 0));
    return () => window.clearTimeout(t);
  }, [inView, reduce, script, shown]);

  const bubbles = SCRIPTS[script]!.slice(0, shown);
  // While Munshi's next line is on its way, it is "typing".
  const typing = inView && !reduce && SCRIPTS[script]![shown]?.from === "munshi";

  return (
    <div ref={box} className="relative mx-auto w-full max-w-[340px]">
      <div aria-hidden className="absolute -inset-10 -z-10 rounded-full bg-accent/20 blur-3xl" />
      <div className="border-beam rounded-[2.5rem] border border-line bg-surface p-2.5 shadow-lift">
        <div className="flex h-[460px] flex-col overflow-hidden rounded-[2rem] bg-paper">
          <div className="flex items-center gap-2.5 border-b border-line bg-surface px-4 py-3">
            <span className="relative grid size-9 place-items-center rounded-xl text-sm font-semibold text-white [background-image:linear-gradient(135deg,var(--accent),var(--accent-2))]">
              म
              <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-surface bg-success" />
            </span>
            <div className="leading-tight">
              <p className="text-sm font-semibold">Munshi</p>
              <p className="text-xs text-success">{typing ? "typing…" : "online"}</p>
            </div>
          </div>
          <div className="flex flex-1 flex-col justify-end gap-2 p-3 text-sm">
            <AnimatePresence mode="popLayout" initial={false}>
              {bubbles.map((b, i) => (
                <motion.div
                  key={`${script}-${i}`}
                  layout
                  initial={{ opacity: 0, y: 14, scale: 0.94 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -10, transition: { duration: 0.2 } }}
                  transition={{ type: "spring", stiffness: 420, damping: 30 }}
                  className={cn(
                    "max-w-[85%]",
                    b.from === "owner" && "self-end",
                    b.from === "munshi" && "self-start",
                    b.from === "receipt" && "self-center",
                  )}
                >
                  {b.from === "owner" ? (
                    <p className="flex items-center gap-2 rounded-2xl rounded-br-md bg-accent px-3.5 py-2 text-on-accent">
                      {b.voice && <Mic className="size-3.5 shrink-0 opacity-80" />}
                      {b.text}
                    </p>
                  ) : b.from === "munshi" ? (
                    <div className="rounded-2xl rounded-bl-md border border-line bg-surface px-3.5 py-2 shadow-card">
                      <p>{b.text}</p>
                      {b.ask && (
                        <div className="mt-2 flex gap-1.5">
                          <span className="rounded-lg bg-accent px-2.5 py-1 text-xs font-medium text-on-accent">Haan</span>
                          <span className="rounded-lg border border-line px-2.5 py-1 text-xs">Nahi</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="flex items-center gap-1.5 rounded-full bg-success-soft px-3 py-1 text-xs font-medium text-success">
                      <Check className="size-3.5" /> {b.text}
                    </p>
                  )}
                </motion.div>
              ))}
              {typing && (
                <motion.div
                  key="typing"
                  layout
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.12 } }}
                  className="flex gap-1 self-start rounded-2xl rounded-bl-md border border-line bg-surface px-3.5 py-3"
                >
                  {[0, 150, 300].map((d) => (
                    <span key={d} className="size-1.5 animate-bounce rounded-full bg-accent" style={{ animationDelay: `${d}ms` }} />
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          <div className="flex items-center gap-2 border-t border-line bg-surface px-3 py-2.5">
            <span className="grid size-9 place-items-center rounded-xl bg-accent text-on-accent">
              <Mic className="size-4" />
            </span>
            <span className="flex flex-1 items-center gap-2 rounded-xl bg-paper px-3 py-2 text-xs text-muted">
              <Waveform className="text-accent" /> Bolo, Munshi likhega…
            </span>
          </div>
        </div>
      </div>
      <div className="mt-5 flex justify-center gap-1.5">
        {SCRIPTS.map((_, i) => (
          <span key={i} className={cn("h-1.5 rounded-full transition-all duration-500", i === script ? "w-6 bg-accent" : "w-1.5 bg-line")} />
        ))}
      </div>
    </div>
  );
}

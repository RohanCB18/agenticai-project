"use client";

// Pick a sentence, see which books it changes. The point of the product, in a visitor's own hands:
// one thing said once lands in the khata, the stock and the order book. Written out here, not
// asked of the model, so it always works and nothing is sent anywhere.

import NumberFlow from "@number-flow/react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { Mic } from "lucide-react";
import { GoodsPicture } from "@/components/ui/goods-picture";
import { cn } from "@/lib/utils";

const PEOPLE = { Ramesh: 650, Fatima: 500, Lakshmi: 1450 };
const SHELF = { Rice: 42, Maggi: 18, "Toor dal": 6 };
const UNIT: Record<string, string> = { Rice: "kg", Maggi: "packets", "Toor dal": "kg" };

type Said = { text: string; language: string; people?: Partial<typeof PEOPLE>; shelf?: Partial<typeof SHELF>; order?: string; reply: string };

const SAID: Said[] = [
  { text: "Ramesh ne 2 kg chawal liya, 120 ka", language: "Hinglish", people: { Ramesh: 120 }, shelf: { Rice: -2 }, reply: "Likh diya. Ramesh ka ab 770 rupaye baaki hai." },
  { text: "ಫಾತಿಮಾ 200 ರೂಪಾಯಿ ಕೊಟ್ಟರು", language: "Kannada", people: { Fatima: -200 }, reply: "ಬರೆದಿದೆ. ಫಾತಿಮಾ ಈಗ 300 ರೂಪಾಯಿ ಕೊಡಬೇಕು." },
  { text: "24 packets of Maggi came in", language: "English", shelf: { Maggi: 24 }, reply: "Added. You have 42 packets of Maggi now." },
  { text: "Sharma Traders se 10 kg toor dal mangwao", language: "Hinglish", order: "10 kg toor dal, ₹1,380", reply: "Sharma Traders: ₹1,380, kal 11 baje. Order karun?" },
  { text: "लक्ष्मी का कितना बाकी है?", language: "Hindi", people: { Lakshmi: 0 }, reply: "लक्ष्मी का 1,450 रुपये बाकी है।" },
];

const page = "rounded-xl bg-surface p-4 transition-shadow duration-300";
const touchedPage = "shadow-[0_0_0_3px_var(--marigold)]";

export function OneSentence() {
  const [at, setAt] = useState(0);
  const said = SAID[at]!;
  const touches = { khata: Boolean(said.people), stock: Boolean(said.shelf), order: Boolean(said.order) };

  return (
    <div className="grid gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
      <div className="flex flex-col gap-2" role="radiogroup" aria-label="Say something to Munshi">
        {SAID.map((s, i) => (
          <button
            key={s.text}
            type="button"
            role="radio"
            aria-checked={i === at}
            onClick={() => setAt(i)}
            className={cn(
              "flex min-h-14 items-center gap-3 rounded-xl px-4 py-2 text-left text-lg leading-tight outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent",
              i === at ? "bg-marigold font-medium text-bahi-deep" : "bg-surface hover:bg-accent-soft",
            )}
          >
            <Mic className={cn("size-5 shrink-0", i !== at && "text-muted")} />
            <span>
              {s.text}
              <span className={cn("block text-sm font-normal", i !== at && "text-muted")}>{s.language}</span>
            </span>
          </button>
        ))}
      </div>

      <div className="grid content-start gap-3 sm:grid-cols-2">
        <div className={cn(page, touches.khata && touchedPage)}>
          <h3 className="text-muted">Khata</h3>
          <ul className="mt-1">
            {Object.entries(PEOPLE).map(([name, owes]) => {
              const change = said.people?.[name as keyof typeof PEOPLE];
              return (
                <li key={name} className="flex items-baseline justify-between border-b border-line/80 py-1.5 last:border-0">
                  <span className={cn("text-lg", change !== undefined && "font-semibold")}>{name}</span>
                  <NumberFlow value={owes + (change ?? 0)} locales="en-IN" format={{ style: "currency", currency: "INR", maximumFractionDigits: 0 }} className={cn("text-lg font-semibold tabular-nums", change !== undefined && "text-bahi")} />
                </li>
              );
            })}
          </ul>
        </div>

        <div className={cn(page, touches.stock && touchedPage)}>
          <h3 className="text-muted">Stock</h3>
          <ul className="mt-1">
            {Object.entries(SHELF).map(([name, left]) => {
              const change = said.shelf?.[name as keyof typeof SHELF];
              return (
                <li key={name} className="flex items-center gap-2.5 border-b border-line/80 py-1 last:border-0">
                  <GoodsPicture name={name} size={30} />
                  <span className={cn("text-lg", change !== undefined && "font-semibold")}>{name}</span>
                  <span className={cn("ml-auto text-lg tabular-nums", change !== undefined && "font-semibold text-bahi")}>
                    <NumberFlow value={left + (change ?? 0)} /> {UNIT[name]}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        <div className={cn(page, "min-h-24", touches.order && touchedPage)}>
          <h3 className="text-muted">Supplier orders</h3>
          <p className={cn("mt-1 text-lg leading-snug", said.order ? "font-semibold" : "text-muted")}>{said.order ? `${said.order}, waiting for your haan` : "None waiting"}</p>
        </div>

        <div className="flex min-h-24 items-start gap-3 rounded-xl bg-accent p-4 text-on-accent">
          <span className="grid size-8 shrink-0 place-items-center rounded-md bg-marigold text-lg leading-none font-bold text-bahi-deep">म</span>
          <AnimatePresence mode="wait" initial={false}>
            <motion.p key={at} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, transition: { duration: 0.08 } }} transition={{ duration: 0.2 }} className="text-lg leading-snug" aria-live="polite">
              {said.reply}
            </motion.p>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

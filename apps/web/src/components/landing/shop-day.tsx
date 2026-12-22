"use client";

// A day at the shop, told as the page scrolls: the hours on the left, the real screens on the right.
// The screens are the app's own components, and the counter works.

import { AnimatePresence, motion } from "motion/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { LiveDemo } from "@/components/landing/live-demo";
import { BillPanel } from "@/components/ui/bill-panel";
import { GoodsPicture } from "@/components/ui/goods-picture";
import { OrderTracking } from "@/components/ui/order-tracking";
import { isWeighed, lineAmount, quickQuantities, rupees } from "@/lib/counter-bill";
import { trackOrder } from "@/lib/order-tracking";
import { cn } from "@/lib/utils";

const HOURS: { time: string; title: string; body: string; screen: ReactNode }[] = [
  { time: "8:10 am", title: "An order comes in before you open", body: "Customers order from your store’s link. They see where it is, you get a Telegram message, and the goods come off your stock.", screen: <OrderScreen /> },
  { time: "11:30 am", title: "The counter gets busy", body: "Tap or scan, then UPI, cash or udhaar. Every bill lowers the stock by itself. Go on, ring something up.", screen: <CounterScreen /> },
  { time: "4:00 pm", title: "Toor dal is running out", body: "Munshi has already asked the wholesaler for a price. One haan orders it and pays, and the delivery adds itself to stock.", screen: <LiveDemo /> },
  { time: "7:00 pm", title: "Time to ask for what’s owed", body: "Munshi works out who is due, and who was asked too recently. Nobody gets a message until you agree.", screen: <ReminderScreen /> },
];

export function ShopDay() {
  const [at, setAt] = useState(0);
  const steps = useRef<(HTMLLIElement | null)[]>([]);

  useEffect(() => {
    const watcher = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setAt(Number((e.target as HTMLElement).dataset.step));
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    for (const el of steps.current) if (el) watcher.observe(el);
    return () => watcher.disconnect();
  }, []);

  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,560px)] lg:gap-14">
      <ol>
        {HOURS.map((h, i) => (
          <li
            key={h.time}
            data-step={i}
            ref={(el) => {
              steps.current[i] = el;
            }}
            className={cn("transition-opacity duration-300 lg:flex lg:min-h-[78vh] lg:flex-col lg:justify-center", at !== i && "lg:opacity-30")}
          >
            <p className="font-display text-2xl font-bold text-bahi">{h.time}</p>
            <h3 className="mt-1 font-display text-3xl leading-tight font-bold text-balance">{h.title}</h3>
            <p className="mt-2 max-w-[44ch] text-lg leading-snug text-muted">{h.body}</p>
            <div className="mt-5 mb-14 lg:hidden">{h.screen}</div>
          </li>
        ))}
      </ol>
      <div className="hidden lg:block">
        <div className="sticky top-0 grid h-dvh place-items-center">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={at} initial={{ opacity: 0, y: 28 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -18, transition: { duration: 0.12 } }} transition={{ type: "spring", stiffness: 320, damping: 32 }} className="w-full">
              {HOURS[at]!.screen}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

const PLACED = Date.parse("2026-12-19T02:40:00Z"); // 8:10 am in India
const TRACKED = trackOrder({ status: "paid", method: "upi", placedAt: new Date(PLACED).toISOString(), total: "₹226" }, "RCB general stores", PLACED + 6 * 60_000)!;

function OrderScreen() {
  return <OrderTracking className="mx-auto max-w-md" orderNumber="A3265FD0" placedOn="Placed today, 8:10 am" total="₹226" products={[{ name: "Milk" }, { name: "Bread" }, { name: "Eggs" }]} {...TRACKED} />;
}

const GOODS = [
  { id: "rice", name: "Rice", unit: "kg", pricePaise: 6200 },
  { id: "maggi", name: "Maggi Noodles", unit: "packet", pricePaise: 1500 },
  { id: "eggs", name: "Eggs", unit: "dozen", pricePaise: 8400 },
  { id: "tea", name: "Red Label Tea", unit: "packet", pricePaise: 15500 },
  { id: "tomato", name: "Tomato", unit: "kg", pricePaise: 3000 },
  { id: "soap", name: "Lifebuoy Soap", unit: "piece", pricePaise: 3800 },
];

/** The counter's own bill, with nothing behind it: totals add up, and paying just clears it. */
function CounterScreen() {
  const [bill, setBill] = useState<Record<string, number>>({ rice: 2, eggs: 1 });
  const [touched, setTouched] = useState<string | null>("rice");
  const [paid, setPaid] = useState<number | null>(null);
  const lines = GOODS.filter((g) => bill[g.id]).map((g) => ({
    ...g,
    quantity: bill[g.id]!,
    amountPaise: lineAmount(bill[g.id]!, g.pricePaise),
    step: isWeighed(g.unit) ? 0.25 : 1,
    quick: isWeighed(g.unit) ? quickQuantities(g.unit) : undefined,
  }));
  const total = lines.reduce((sum, l) => sum + l.amountPaise, 0);
  const set = (id: string, quantity: number) => {
    setTouched(id);
    setPaid(null);
    setBill((b) => ({ ...b, [id]: quantity }));
  };

  return (
    <div className="mx-auto grid max-w-md overflow-hidden rounded-2xl bg-paper shadow-lift sm:max-w-none sm:grid-cols-[minmax(0,1fr)_300px]">
      <div className="grid auto-rows-max grid-cols-3 gap-2 p-3 sm:grid-cols-2">
        {GOODS.map((g) => (
          <button key={g.id} type="button" onClick={() => set(g.id, (bill[g.id] ?? 0) + 1)} className="group rounded-xl bg-surface p-2 text-left outline-none hover:shadow-lift focus-visible:ring-2 focus-visible:ring-accent">
            <GoodsPicture name={g.name} size={48} className="mx-auto transition-transform group-hover:scale-110 group-active:scale-90" />
            <span className="mt-1 block truncate leading-tight font-medium">{g.name}</span>
            <span className="font-bold">{rupees(g.pricePaise)}</span>
          </button>
        ))}
      </div>
      <BillPanel
        className="h-[400px]"
        lines={lines}
        totalPaise={total}
        activeId={touched}
        onQuantity={set}
        onPrice={() => {}}
        onRemove={(id) => set(id, 0)}
      >
        <button
          type="button"
          disabled={total === 0}
          onClick={() => {
            setPaid(total);
            setBill({});
          }}
          className="h-11 w-full rounded-xl bg-accent text-lg font-semibold text-on-accent outline-none hover:brightness-110 focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:opacity-40"
        >
          {paid !== null && total === 0 ? `Paid ${rupees(paid)}` : "Take cash"}
        </button>
      </BillPanel>
    </div>
  );
}

const DUE = [
  { name: "Lakshmi", why: "34 days", owed: "₹1,450" },
  { name: "Mohan", why: "21 days", owed: "₹920" },
  { name: "Ramesh", why: "16 days", owed: "₹650" },
];

function ReminderScreen() {
  const [answer, setAnswer] = useState<"haan" | "nahi" | null>(null);
  return (
    <div className="mx-auto max-w-md rounded-2xl bg-[#dfe7df] p-4">
      <div className="rounded-2xl rounded-bl-sm bg-white p-4 text-lg leading-snug">
        <p>Three people have owed you for a while. Shall I send them a UPI link?</p>
        <ul className="mt-2">
          {DUE.map((d) => (
            <li key={d.name} className="flex items-baseline gap-2 border-b border-line/80 py-1.5 last:border-0">
              <span className="font-semibold">{d.name}</span>
              <span className="text-muted">{d.why}</span>
              <span className="ml-auto font-semibold tabular-nums">{d.owed}</span>
              {answer === "haan" && <Check className="size-5 shrink-0 animate-pop text-success" aria-label="Link made" />}
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {(["haan", "nahi"] as const).map((a) => (
          <button key={a} type="button" aria-pressed={answer === a} onClick={() => setAnswer(a)} className={cn("h-11 rounded-xl text-lg font-semibold outline-none focus-visible:ring-2 focus-visible:ring-accent", answer === a ? "bg-accent text-on-accent" : "bg-white hover:bg-accent-soft")}>
            {a === "haan" ? "Haan, bhejo" : "Aaj nahi"}
          </button>
        ))}
      </div>
      <p className="mt-2 min-h-7 px-1 text-lg" aria-live="polite">
        {answer === "haan" ? "Three links made, ready to forward on WhatsApp." : answer === "nahi" ? "Okay, no reminders this time." : ""}
      </p>
    </div>
  );
}

"use client";

// The shop's shelf: loose goods in jars filled to the stock there is, packets and pieces stacked
// up. When stock changes while the page is open, the jar's level moves and the change floats off it.

import Link from "next/link";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { useState } from "react";
import { GoodsPicture } from "@/components/ui/goods-picture";
import { button } from "@/components/ui/kit";
import { cn } from "@/lib/utils";
import { AskButton } from "./ask-button";

export type ShelfGoods = {
  id: string;
  name: string;
  aliases: string[];
  unit: string;
  stock: number;
  /** 1 is three times the alert level. */
  fill: number;
  low: boolean;
  /** "Sells 2 kg a day, so it lasts about 4 days." */
  about: string;
  /** What "Order more" writes in the chat box. */
  ask: string;
};

// What a jar of it looks like. Goods without one here are packets, pieces and vegetables: they stack.
const IN_JAR: [RegExp, string][] = [
  [/besan|gram flour/, "#f0c24a"],
  [/rava|sooji|suji|maida|salt|namak/, "#ece6d6"],
  [/moong|green gram/, "#9bb04c"],
  [/toor|dal|chana|rajma|beans/, "#e2952f"],
  [/rice|chawal|poha/, "#efe5c8"],
  [/atta|wheat|flour/, "#dcbd8b"],
  [/sugar|cheeni/, "#e4ebf2"],
  [/ghee|honey|jaggery/, "#eeb02d"],
  [/oil/, "#f3c33b"],
  [/chilli|mirch/, "#c33a22"],
  [/turmeric|haldi/, "#e8a91c"],
  [/peanut|groundnut/, "#c98f56"],
];
const jarColour = (g: ShelfGoods) => (/^(kg|g|gm|ltr|l|litre|ml)$/i.test(g.unit) ? IN_JAR.find(([words]) => words.test([g.name, ...g.aliases].join(" ").toLowerCase()))?.[1] : undefined);

const amount = (n: number) => Number(n.toFixed(2));
const settle = { type: "spring", stiffness: 120, damping: 14 } as const;

function Jar({ goods, colour, delay }: { goods: ShelfGoods; colour: string; delay: number }) {
  const level = goods.stock <= 0 ? 0 : Math.min(100, Math.max(9, goods.fill * 100));
  return (
    <span className="relative block h-[88px] w-[68px]">
      <span className="absolute inset-x-[7px] top-0 z-10 h-[15px] rounded-t-md rounded-b-[3px] bg-bahi shadow-[inset_0_-4px_0_var(--bahi-deep)]" />
      <span className="absolute inset-x-0 top-[13px] bottom-0 overflow-hidden rounded-t-[16px] rounded-b-[12px] border-2 border-[#aebccb] bg-[#f3f7fb]">
        <motion.span className="absolute inset-x-0 bottom-0" style={{ background: colour }} initial={{ height: "0%" }} animate={{ height: `${level}%` }} transition={{ ...settle, delay }}>
          {level > 0 && <span className="absolute inset-x-0 -top-[5px] h-[10px] rounded-[50%]" style={{ background: `color-mix(in oklab, ${colour} 78%, white)` }} />}
        </motion.span>
        <GoodsPicture name={goods.name} aliases={goods.aliases} size={38} className={cn("absolute bottom-1.5 left-1/2 -translate-x-1/2", goods.stock <= 0 && "opacity-35 grayscale")} />
        <span className="absolute top-2.5 bottom-3 left-[7px] w-[5px] rounded-full bg-white/75" />
      </span>
    </span>
  );
}

/** Where each one stands: three below, two on them, one on top. */
const PLACES = [
  [0, 0],
  [26, 0],
  [52, 0],
  [13, 25],
  [39, 25],
  [26, 50],
] as const;

function Stack({ goods, delay }: { goods: ShelfGoods; delay: number }) {
  const count = goods.stock <= 0 ? 0 : Math.min(PLACES.length, Math.max(1, Math.ceil(goods.fill * PLACES.length)));
  return (
    <span className="relative block h-[88px] w-[90px]">
      {count === 0 && <GoodsPicture name={goods.name} aliases={goods.aliases} size={38} className="absolute bottom-0 left-[26px] opacity-30 grayscale" />}
      <AnimatePresence>
        {PLACES.slice(0, count).map(([left, bottom], i) => (
          <motion.span
            key={i}
            className="absolute"
            style={{ left, bottom }}
            initial={{ y: -36, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -30, opacity: 0, transition: { duration: 0.25 } }}
            transition={{ type: "spring", stiffness: 420, damping: 22, delay: delay + i * 0.05 }}
          >
            <GoodsPicture name={goods.name} aliases={goods.aliases} size={38} />
          </motion.span>
        ))}
      </AnimatePresence>
    </span>
  );
}

function OnShelf({ goods, chosen, onChoose, index }: { goods: ShelfGoods; chosen: boolean; onChoose: () => void; index: number }) {
  const [seen, setSeen] = useState(goods.stock);
  const [change, setChange] = useState<{ by: number; times: number } | null>(null);
  if (seen !== goods.stock) {
    setSeen(goods.stock);
    setChange({ by: goods.stock - seen, times: (change?.times ?? 0) + 1 });
  }
  const colour = jarColour(goods);
  const delay = Math.min(index, 14) * 0.035;

  return (
    <button
      type="button"
      onClick={onChoose}
      onFocus={onChoose}
      // On a move, not on enter: scrolling the page past a still mouse shouldn't choose anything.
      onPointerMove={(e) => e.pointerType === "mouse" && !chosen && onChoose()}
      aria-pressed={chosen}
      aria-label={`${goods.name}, ${amount(goods.stock)} ${goods.unit} left`}
      className="group relative flex h-full w-full flex-col items-center outline-none"
    >
      <span className="flex h-[108px] items-end">
        <motion.span key={change?.times ?? 0} animate={change ? { rotate: [0, -5, 4, -2, 0] } : undefined} transition={{ duration: 0.6 }} className="block origin-bottom">
          <span className={cn("block origin-bottom transition-transform duration-200 ease-out group-active:scale-95", chosen && "scale-[1.08]")}>
            {colour ? <Jar goods={goods} colour={colour} delay={delay} /> : <Stack goods={goods} delay={delay} />}
          </span>
        </motion.span>
      </span>
      {change && (
        <motion.span
          key={`by-${change.times}`}
          aria-hidden
          className={cn("absolute top-1 z-20 rounded-md px-1.5 text-sm font-bold text-white", change.by > 0 ? "bg-success" : "bg-bahi")}
          initial={{ y: 26, opacity: 0 }}
          animate={{ y: [26, 0, 0, -10], opacity: [0, 1, 1, 0] }}
          transition={{ duration: 2.6, times: [0, 0.15, 0.8, 1] }}
        >
          {change.by > 0 ? "+" : "−"}
          {amount(Math.abs(change.by))} {goods.unit}
        </motion.span>
      )}
      {/* The price tag on the edge of the plank. */}
      <span className={cn("mt-[7px] w-[calc(100%-10px)] rounded-[5px] px-1 pt-[3px] pb-0.5 text-center leading-none shadow-sm transition-colors", goods.low ? "bg-bahi text-white" : "bg-white text-ink", chosen && "ring-2 ring-marigold")}>
        <span className="block truncate text-[13px]">{goods.name}</span>
        <span className="mt-0.5 block truncate text-[13px] font-bold tabular-nums">
          {goods.stock <= 0 ? "Sold out" : `${amount(goods.stock)} ${goods.unit}`}
        </span>
      </span>
    </button>
  );
}

export function Shelf({ goods }: { goods: ShelfGoods[] }) {
  const [chosenId, setChosen] = useState<string | null>(null);
  const chosen = goods.find((g) => g.id === chosenId) ?? goods[0];
  const low = goods.filter((g) => g.low).length;

  return (
    <MotionConfig reducedMotion="user">
      <section className="overflow-hidden rounded-2xl bg-surface" aria-label="Your shelf">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pt-3.5 pb-1 sm:px-5">
          <h2 className="font-display text-lg font-semibold">
            Your shelf {low > 0 && <span className="font-normal text-danger">{low} running low</span>}
          </h2>
          <div className="flex gap-2">
            <Link href="/dashboard/products" className={button({ variant: "ghost", size: "sm" })}>
              All {goods.length} products
            </Link>
            <AskButton ask="Jo kam hai uska order Sharma Traders se mangwao" className={button({ variant: "secondary", size: "sm" })}>
              Order what&rsquo;s low
            </AskButton>
          </div>
        </div>

        <motion.ul layoutScroll className="shelf-planks no-scrollbar grid auto-cols-[104px] grid-flow-col auto-rows-[156px] overflow-x-auto px-2 md:grid-flow-row md:grid-cols-7 md:px-3 lg:grid-cols-9 xl:grid-cols-11">
          {goods.slice(0, 22).map((g, i) => (
            // Two planks at every width; the rest is on the Products page.
            <motion.li key={g.id} layout="position" transition={{ type: "spring", stiffness: 260, damping: 30 }} className={cn("min-w-0", i >= 18 ? "md:max-xl:hidden" : i >= 14 && "md:max-lg:hidden")}>
              <OnShelf goods={g} index={i} chosen={g.id === chosen?.id} onChoose={() => setChosen(g.id)} />
            </motion.li>
          ))}
        </motion.ul>

        {chosen && (
          <div className="flex min-h-[60px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 sm:px-5">
            <p className="min-w-0 flex-1 basis-64 text-[15px]" aria-live="polite">
              <span className="font-semibold">{chosen.name}</span> <span className="text-muted">{chosen.about}</span>
            </p>
            <AskButton ask={chosen.ask} label={`Order more ${chosen.name}`} className={button({ size: "sm" })}>
              Order more
            </AskButton>
          </div>
        )}
      </section>
    </MotionConfig>
  );
}

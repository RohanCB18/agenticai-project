"use client";

// The top of the dashboard: today's takings next to a usual day, and the slips ("parchi") Munshi
// leaves for the owner. A slip can be flicked aside to read the next; nothing is lost by it.

import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { Check, Hand } from "lucide-react";
import { useState } from "react";
import { GoodsPicture } from "@/components/ui/goods-picture";
import { button } from "@/components/ui/kit";
import { NumberTicker, Waveform } from "@/components/ui/motion";
import type { Slip } from "@/lib/today";
import { AskButton } from "./ask-button";

export type TodayBoardProps = {
  /** "Wednesday 23 December" */
  date: string;
  soldPaise: number;
  collectedPaise: number;
  givenPaise: number;
  /** The average day's sales. Null when there are too few days to tell. */
  usualPaise: number | null;
  slips: Slip[];
};

const rupees = (paise: number) => `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;

export function TodayBoard({ date, soldPaise, collectedPaise, givenPaise, usualPaise, slips }: TodayBoardProps) {
  const share = usualPaise ? soldPaise / usualPaise : null;
  return (
    <MotionConfig reducedMotion="user">
      <section className="grid gap-x-8 gap-y-4 overflow-hidden rounded-2xl bg-marigold p-4 text-bahi-deep sm:p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] xl:grid-cols-[minmax(0,1fr)_minmax(0,560px)]" aria-label="Today">
        <div className="flex min-w-0 flex-col">
          <h2 className="text-[15px] font-medium">Sold today, {date}</h2>
          <NumberTicker value={soldPaise} kind="inr" className="font-display text-[52px] leading-[1.05] font-bold sm:text-[64px]" />
          {share !== null && (
            <div className="mt-1.5 max-w-xl">
              <div className="relative h-3 overflow-hidden rounded-full bg-bahi-deep/15">
                <motion.span className="absolute inset-y-0 left-0 rounded-full bg-bahi" initial={{ width: 0 }} animate={{ width: `${Math.min(100, share * 100)}%` }} transition={{ type: "spring", stiffness: 60, damping: 16 }} />
              </div>
              <p className="mt-1 text-[15px]">
                {share >= 1 ? `Past your usual day of ${rupees(usualPaise!)}` : soldPaise === 0 ? `Nothing sold yet. A usual day is ${rupees(usualPaise!)}` : `${Math.round(share * 100)}% of your usual day, ${rupees(usualPaise!)}`}
              </p>
            </div>
          )}
          <dl className="mt-auto flex flex-wrap gap-x-8 gap-y-1 pt-2.5">
            <div className="flex items-baseline gap-2">
              <dt className="text-[15px]">Collected</dt>
              <dd className="font-display text-lg font-bold">
                <NumberTicker value={collectedPaise} kind="inr" />
              </dd>
            </div>
            <div className="flex items-baseline gap-2">
              <dt className="text-[15px]">Given on udhaar</dt>
              <dd className="font-display text-lg font-bold">
                <NumberTicker value={givenPaise} kind="inr" />
              </dd>
            </div>
          </dl>
        </div>
        <Slips slips={slips} />
      </section>
    </MotionConfig>
  );
}

function Slips({ slips }: { slips: Slip[] }) {
  const [topId, setTop] = useState<string | null>(null);
  const [turned, setTurned] = useState(0);
  const at = Math.max(0, slips.findIndex((s) => s.id === topId));
  const top = slips[at];
  const next = () => {
    if (slips.length < 2) return;
    setTop(slips[(at + 1) % slips.length]!.id);
    setTurned((n) => n + 1);
  };

  if (!top) {
    return (
      <div className="parchi flex min-h-[148px] items-center gap-4 self-center bg-surface px-5 py-4 text-ink">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-success-soft text-success">
          <Check className="size-6" />
        </span>
        <p>
          <span className="block font-display text-lg leading-snug font-semibold">Nothing needs you right now</span>
          <span className="text-[15px] text-muted">Munshi leaves a slip here when something does.</span>
        </p>
      </div>
    );
  }

  return (
    <div className="relative min-h-[156px] self-center" role="group" aria-label={`Slips from Munshi, ${at + 1} of ${slips.length}`}>
      {slips.length > 2 && <span aria-hidden className="absolute inset-x-3 top-0 bottom-4 rotate-[2.6deg] bg-[#ffeebd]" />}
      {slips.length > 1 && <span aria-hidden className="absolute inset-x-1.5 top-0 bottom-4 -rotate-[1.6deg] bg-[#fff7e0]" />}
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.article
          key={`${top.id}-${turned}`}
          drag={slips.length > 1 ? "x" : false}
          dragSnapToOrigin
          dragElastic={0.7}
          onDragEnd={(_, info) => {
            if (Math.abs(info.offset.x) > 80 || Math.abs(info.velocity.x) > 500) next();
          }}
          initial={{ y: -18, rotate: -2.5, opacity: 0 }}
          animate={{ y: 0, rotate: 0, opacity: 1 }}
          exit={{ x: 260, rotate: 14, opacity: 0, transition: { duration: 0.28, ease: "easeIn" } }}
          whileDrag={{ rotate: 3, cursor: "grabbing" }}
          transition={{ type: "spring", stiffness: 380, damping: 28 }}
          className="parchi relative flex min-h-[156px] touch-pan-y flex-col bg-surface px-5 pt-4 pb-6 text-ink"
        >
          {slips.length > 1 && (
            <span className="absolute top-3.5 right-5 text-sm text-muted tabular-nums">
              {at + 1} of {slips.length}
            </span>
          )}
          <div className="flex items-start gap-3 pr-12">
            <SlipMark slip={top} />
            <div className="min-w-0">
              <h3 className="font-display text-xl leading-tight font-semibold text-balance">{top.title}</h3>
              <p className="mt-0.5 text-[15px] leading-snug text-muted">{top.text}</p>
            </div>
          </div>
          <div className="mt-auto flex items-center gap-2 pt-3">
            {top.ask && (
              <AskButton ask={top.ask} className={button({ size: "sm" })}>
                {top.action}
              </AskButton>
            )}
            {slips.length > 1 && (
              <button type="button" onClick={next} className={button({ variant: top.ask ? "ghost" : "secondary", size: "sm", className: top.ask ? "ml-auto" : undefined })}>
                Next slip
              </button>
            )}
          </div>
        </motion.article>
      </AnimatePresence>
    </div>
  );
}

function SlipMark({ slip }: { slip: Slip }) {
  if (slip.kind === "thinking") {
    return (
      <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-accent text-on-accent">
        <Waveform className="h-5" />
      </span>
    );
  }
  if (slip.goods) return <GoodsPicture name={slip.goods.name} aliases={slip.goods.aliases} size={48} className="shrink-0" />;
  if (slip.kind === "ask") {
    return (
      <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
        <Hand className="size-6" />
      </span>
    );
  }
  return <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-danger-soft font-display text-lg font-bold text-bahi">{[...slip.title][0]}</span>;
}

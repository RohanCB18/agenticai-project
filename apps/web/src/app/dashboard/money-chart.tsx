"use client";

// The dashboard's one big picture: rupees per day for sales, money collected and udhaar given. The
// figures are the tabs, so choosing a number shows its days. Bars, because each day is a total.

import { motion } from "motion/react";
import { useRef, useState } from "react";
import { NumberTicker } from "@/components/ui/motion";
import type { KpiMetricData, KpiPeriod } from "@/lib/dashboard-metrics";
import { cn } from "@/lib/utils";

export type MoneyMetric = { key: string; label: string; color: string; upIsGood: boolean; data: KpiMetricData };

const PERIODS: { id: KpiPeriod; label: string }[] = [
  { id: "7D", label: "7 days" },
  { id: "30D", label: "30 days" },
  { id: "90D", label: "90 days" },
];
const DAY = 86_400_000;
const dayName = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" });
const short = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });

export function MoneyChart({ metrics, now }: { metrics: MoneyMetric[]; now: number }) {
  const [key, setKey] = useState(metrics[0]!.key);
  const [period, setPeriod] = useState<KpiPeriod>("30D");
  const [hover, setHover] = useState<number | null>(null);
  const plot = useRef<HTMLDivElement>(null);

  const metric = metrics.find((m) => m.key === key)!;
  const { series } = metric.data[period];
  const top = Math.max(1, ...series);
  const dateOf = (i: number) => now - (series.length - 1 - i) * DAY;
  const shown = hover !== null && hover < series.length ? hover : null;

  const follow = (clientX: number) => {
    const box = plot.current?.getBoundingClientRect();
    if (!box) return;
    setHover(Math.min(series.length - 1, Math.max(0, Math.floor(((clientX - box.left) / box.width) * series.length))));
  };

  return (
    <section className="flex min-w-0 flex-col rounded-2xl bg-surface" aria-label="Money in and out">
      <div className="flex flex-wrap items-stretch">
        <div role="tablist" aria-label="What to show" className="flex min-w-0 flex-1">
          {metrics.map((m) => {
            const on = m.key === key;
            const total = m.data[period].series.reduce((a, b) => a + b, 0);
            const { delta } = m.data[period];
            return (
              <button
                key={m.key}
                role="tab"
                aria-selected={on}
                onClick={() => setKey(m.key)}
                className="relative min-w-0 flex-1 px-4 pt-3 pb-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset sm:px-5"
              >
                <span className={cn("block truncate text-[15px]", on ? "font-medium" : "text-muted")}>{m.label}</span>
                <NumberTicker value={Math.round(total * 100)} kind="inr" className={cn("font-display text-xl leading-tight font-bold sm:text-[26px]", !on && "text-muted")} />
                <span className="block h-5 text-sm text-muted">
                  {delta !== 0 && (
                    <span className={delta > 0 === m.upIsGood ? "text-success" : "text-danger"}>
                      {delta > 0 ? "Up" : "Down"} {Math.abs(Math.round(delta))}%
                    </span>
                  )}
                </span>
                {on && <motion.span layoutId="metric-line" className="absolute inset-x-4 bottom-0 h-[3px] rounded-full sm:inset-x-5" style={{ background: m.color }} transition={{ type: "spring", stiffness: 480, damping: 40 }} />}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-line px-4 pt-3 sm:px-5">
        <p className="min-w-0 truncate text-[15px]" aria-live="polite">
          {shown === null ? (
            <span className="text-muted">Each bar is a day</span>
          ) : (
            <>
              <span className="text-muted">{dayName(dateOf(shown))}</span> <NumberTicker value={Math.round(series[shown]! * 100)} kind="inr" className="ml-1 font-semibold" />
            </>
          )}
        </p>
        <div className="flex shrink-0 rounded-lg bg-paper p-0.5" role="group" aria-label="Period">
          {PERIODS.map((p) => (
            <button
              key={p.id}
              aria-pressed={period === p.id}
              onClick={() => {
                setPeriod(p.id);
                setHover(null);
              }}
              className="relative rounded-md px-2.5 py-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {period === p.id && <motion.span layoutId="period" className="absolute inset-0 rounded-md bg-surface shadow-sm" transition={{ type: "spring", stiffness: 500, damping: 40 }} />}
              <span className={cn("relative", period === p.id ? "font-medium" : "text-muted")}>{p.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="px-4 pt-3 pb-3 sm:px-5">
        <div
          ref={plot}
          onPointerMove={(e) => follow(e.clientX)}
          onPointerDown={(e) => follow(e.clientX)}
          onPointerLeave={() => setHover(null)}
          className="relative flex h-40 touch-pan-y items-end border-b border-ink/70 lg:h-[clamp(120px,30vh,240px)]"
          role="img"
          aria-label={`${metric.label} for each of the last ${series.length} days, highest ₹${Math.round(top).toLocaleString("en-IN")}`}
        >
          {[1, 0.5].map((line) => (
            <span key={line} aria-hidden className="pointer-events-none absolute inset-x-0 border-t border-line" style={{ bottom: `${line * 92}%` }}>
              {line === 1 && <span className="absolute right-0 bottom-0.5 text-sm text-muted tabular-nums">₹{Math.round(top).toLocaleString("en-IN")}</span>}
            </span>
          ))}
          {series.map((v, i) => (
            <span key={`${period}-${i}`} className="relative flex h-full min-w-0 flex-1 items-end justify-center px-px sm:px-[1.5px]">
              {shown === i && <span aria-hidden className="absolute inset-0 bg-ink/[0.06]" />}
              <motion.span
                className="relative w-full max-w-9 rounded-t-[4px]"
                initial={{ height: 0 }}
                animate={{ height: v > 0 ? `${Math.max(2, (v / top) * 92)}%` : "0%", backgroundColor: metric.color, opacity: shown === null || shown === i ? 1 : 0.4 }}
                transition={{ height: { type: "spring", stiffness: 260, damping: 30, delay: (i / series.length) * 0.18 }, opacity: { duration: 0.12 }, backgroundColor: { duration: 0.2 } }}
              />
            </span>
          ))}
        </div>
        <div className="mt-1.5 flex justify-between text-sm text-muted">
          <span>{short(dateOf(0))}</span>
          <span>{short(dateOf(Math.floor((series.length - 1) / 2)))}</span>
          <span>Today</span>
        </div>
      </div>
    </section>
  );
}

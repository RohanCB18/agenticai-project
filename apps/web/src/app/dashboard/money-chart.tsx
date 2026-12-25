"use client";

// Rupees per day for sales, money collected and udhaar given. The figures are the tabs, so choosing
// a number shows its days. Bars, because each day is a total. Pointing at a day, or moving through
// them with the arrow keys, shows all three figures for it.

import { AnimatePresence, motion, MotionConfig } from "motion/react";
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
  const active = series.filter((v) => v > 0);
  const average = active.length >= 3 ? active.reduce((a, b) => a + b, 0) / active.length : null;
  const best = active.length >= 3 ? series.indexOf(top) : null;
  const centre = (i: number) => ((i + 0.5) / series.length) * 100;
  /** Keeps a label over a bar near either edge inside the chart. */
  const shift = (i: number) => (centre(i) < 16 ? "0%" : centre(i) > 84 ? "-100%" : "-50%");

  const follow = (clientX: number) => {
    const box = plot.current?.getBoundingClientRect();
    if (!box) return;
    setHover(Math.min(series.length - 1, Math.max(0, Math.floor(((clientX - box.left) / box.width) * series.length))));
  };

  return (
    <MotionConfig reducedMotion="user">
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
                  <NumberTicker value={Math.round(total) * 100} kind="inr" className={cn("font-display text-xl leading-tight font-bold sm:text-[26px]", !on && "text-muted")} />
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
          <p className="min-w-0 truncate text-[15px] text-muted">{average === null ? "Each bar is a day" : `Usual day ₹${Math.round(average).toLocaleString("en-IN")}`}</p>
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
            tabIndex={0}
            onPointerMove={(e) => follow(e.clientX)}
            onPointerDown={(e) => follow(e.clientX)}
            onPointerLeave={() => setHover(null)}
            onBlur={() => setHover(null)}
            onKeyDown={(e) => {
              const step = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
              if (!step) return;
              e.preventDefault();
              setHover(Math.min(series.length - 1, Math.max(0, (shown ?? series.length - (step < 0 ? 0 : 1)) + step)));
            }}
            className="relative flex h-44 touch-pan-y items-end rounded-t-md border-b border-ink/70 outline-none focus-visible:ring-2 focus-visible:ring-accent lg:h-[clamp(150px,34vh,260px)]"
            role="img"
            aria-label={`${metric.label} for each of the last ${series.length} days, highest ₹${Math.round(top).toLocaleString("en-IN")} on ${dayName(dateOf(series.indexOf(top)))}`}
          >
            {average !== null && (
              <motion.span aria-hidden className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-dashed border-ink/35" initial={false} animate={{ bottom: `${(average / top) * 80}%` }} transition={{ type: "spring", stiffness: 200, damping: 30 }} />
            )}
            {best !== null && shown === null && (
              <span aria-hidden className="pointer-events-none absolute bottom-[calc(80%+4px)] text-sm font-medium whitespace-nowrap" style={{ left: `${centre(best)}%`, translate: shift(best) }}>
                Best day ₹{Math.round(top).toLocaleString("en-IN")}
              </span>
            )}
            {series.map((v, i) => {
              const last = i === series.length - 1;
              return (
                <span key={`${period}-${i}`} className="relative flex h-full min-w-0 flex-1 items-end justify-center px-px">
                  {shown === i && <span aria-hidden className="absolute inset-0 bg-ink/[0.06]" />}
                  <motion.span
                    className="relative w-full max-w-9 rounded-t-[4px]"
                    // Today isn't over: its bar is striped.
                    style={last ? { backgroundImage: "repeating-linear-gradient(135deg, rgb(255 255 255 / 0.45) 0 3px, transparent 3px 7px)" } : undefined}
                    initial={{ height: 0 }}
                    animate={{ height: v > 0 ? `${Math.max(2, (v / top) * 80)}%` : "0%", backgroundColor: metric.color, opacity: shown === null || shown === i ? 1 : 0.4 }}
                    transition={{ height: { type: "spring", stiffness: 260, damping: 26, delay: (i / series.length) * 0.25 }, opacity: { duration: 0.12 }, backgroundColor: { duration: 0.2 } }}
                  />
                </span>
              );
            })}
            <AnimatePresence>
              {shown !== null && (
                <motion.div
                  className="pointer-events-none absolute top-0 z-20 rounded-xl bg-ink px-3 py-2 text-sm whitespace-nowrap text-white shadow-lift"
                  initial={{ opacity: 0, left: `${centre(shown)}%`, x: shift(shown) }}
                  animate={{ opacity: 1, left: `${centre(shown)}%`, x: shift(shown) }}
                  exit={{ opacity: 0 }}
                  transition={{ type: "spring", stiffness: 600, damping: 45 }}
                >
                  <p className="text-white/75">{shown === series.length - 1 ? "Today so far" : dayName(dateOf(shown))}</p>
                  <dl className="mt-0.5 grid grid-cols-[auto_1fr_auto] items-center gap-x-2">
                    {metrics.map((m) => (
                      <div key={m.key} className={cn("contents", m.key !== key && "text-white/75")}>
                        <dt aria-hidden className="h-[3px] w-3 rounded-full" style={{ background: `color-mix(in oklab, ${m.color} 70%, white)` }} />
                        <dt>{m.label}</dt>
                        <dd className="text-right font-semibold tabular-nums">₹{Math.round(m.data[period].series[shown] ?? 0).toLocaleString("en-IN")}</dd>
                      </div>
                    ))}
                  </dl>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          <div className="mt-1.5 flex justify-between text-sm text-muted">
            <span>{short(dateOf(0))}</span>
            <span>{short(dateOf(Math.floor((series.length - 1) / 2)))}</span>
            <span>Today</span>
          </div>
        </div>
      </section>
    </MotionConfig>
  );
}

"use client";

// "KPI Stat Card" by emiralbayrak038, from 21st.dev (https://21st.dev/r/emiralbayrak038/kpi-stat-card).
// Adapted for Munshi: its colour tokens, rupees (en-IN), motion/react, and real ledger data in place
// of the demo series.

import { animate, AnimatePresence, motion } from "motion/react";
import { ArrowDownRight, ArrowUpRight, BarChart3 } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { KPI_PERIODS, type KpiMetricData, type KpiPeriod } from "@/lib/dashboard-metrics";
import { cn } from "@/lib/utils";

export interface KpiMetric {
  key: string;
  label: string;
  /** "inr": the series is rupees. */
  format: "inr" | "number";
  tone: "accent" | "success" | "warn";
  /** When a rise is bad news (udhaar going out), the change badge turns red instead of green. */
  upIsGood?: boolean;
  data: KpiMetricData;
}

const PERIODS = Object.keys(KPI_PERIODS) as KpiPeriod[];

const TONES = {
  accent: { text: "text-accent", dot: "bg-accent", ring: "border-accent" },
  success: { text: "text-success", dot: "bg-success", ring: "border-success" },
  warn: { text: "text-warn", dot: "bg-warn", ring: "border-warn" },
} as const;

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const formatValue = (v: number, format: KpiMetric["format"]) => (format === "inr" ? inr.format(v) : num.format(v));
const sum = (series: number[]) => series.reduce((a, b) => a + b, 0);

function CountUp({ value, format }: { value: number; format: KpiMetric["format"] }) {
  const [display, setDisplay] = useState(0);
  const current = useRef(0);
  useEffect(() => {
    const controls = animate(current.current, value, {
      duration: 0.9,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => {
        current.current = v;
        setDisplay(v);
      },
    });
    return () => controls.stop();
  }, [value]);
  return <>{formatValue(display, format)}</>;
}

function DeltaBadge({ delta, upIsGood = true, size = "sm" }: { delta: number; upIsGood?: boolean; size?: "sm" | "xs" }) {
  const up = delta >= 0;
  const good = up === upIsGood || delta === 0;
  return (
    <motion.span
      key={delta}
      initial={{ opacity: 0, y: 3 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className={cn(
        "inline-flex items-center gap-0.5 rounded-md font-medium tabular-nums",
        size === "sm" ? "px-1.5 py-0.5 text-xs" : "px-1 py-px text-[10px]",
        good ? "bg-success-soft text-success" : "bg-danger-soft text-danger",
      )}
    >
      {up ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}
      {up ? "+" : "−"}
      {Math.abs(delta).toFixed(1)}%
    </motion.span>
  );
}

function smoothPath(pts: { x: number; y: number }[]) {
  if (!pts.length) return "";
  let d = `M ${pts[0]!.x} ${pts[0]!.y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[i + 2] ?? p2;
    d += ` C ${p1.x + (p2.x - p0.x) / 6} ${p1.y + (p2.y - p0.y) / 6}, ${p2.x - (p3.x - p1.x) / 6} ${p2.y - (p3.y - p1.y) / 6}, ${p2.x} ${p2.y}`;
  }
  return d;
}

const W = 320;
const H = 120;
const PAD_T = 14;
const PAD_B = 6;
const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface";

export function KpiStatCard({
  title = "Overview",
  metrics,
  defaultPeriod = "30D",
  endDate,
  className,
}: {
  title?: string;
  metrics: KpiMetric[];
  defaultPeriod?: KpiPeriod;
  /** The last day of every series (today). */
  endDate: number;
  className?: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [period, setPeriod] = useState<KpiPeriod>(defaultPeriod);
  const [metricKey, setMetricKey] = useState(metrics[0]?.key ?? "");
  const [hover, setHover] = useState<number | null>(null);
  const chartRef = useRef<HTMLDivElement>(null);

  const metric = metrics.find((m) => m.key === metricKey) ?? metrics[0];
  const series = useMemo(() => metric?.data[period].series ?? [], [metric, period]);
  const tone = TONES[metric?.tone ?? "accent"];
  const chartKey = `${metric?.key}-${period}`;

  const dateAt = (i: number) =>
    new Date(endDate - (series.length - 1 - i) * 86_400_000).toLocaleDateString("en-IN", { month: "short", day: "numeric", timeZone: "Asia/Kolkata" });

  const points = useMemo(() => {
    if (!series.length) return [];
    const min = Math.min(...series);
    const max = Math.max(...series);
    const span = max - min || 1;
    return series.map((v, i) => ({
      x: series.length > 1 ? (i / (series.length - 1)) * W : W / 2,
      y: PAD_T + (1 - (v - min) / span) * (H - PAD_T - PAD_B),
    }));
  }, [series]);

  const line = smoothPath(points);
  const area = points.length ? `${line} L ${W} ${H} L 0 ${H} Z` : "";
  const empty = series.every((v) => v === 0);

  const onPointer = (e: PointerEvent<HTMLDivElement>) => {
    const rect = chartRef.current?.getBoundingClientRect();
    if (!rect || series.length < 2) return;
    const ratio = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1);
    setHover(Math.round(ratio * (series.length - 1)));
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!series.length) return;
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const dir = e.key === "ArrowRight" ? 1 : -1;
      setHover((h) => Math.min(Math.max((h ?? (dir > 0 ? -1 : series.length)) + dir, 0), series.length - 1));
    } else if (e.key === "Home") setHover(0);
    else if (e.key === "End") setHover(series.length - 1);
    else if (e.key === "Escape") setHover(null);
  };

  const hp = hover !== null ? points[hover] : null;
  const hxPct = hp ? (hp.x / W) * 100 : 0;
  const hyPct = hp ? (hp.y / H) * 100 : 0;

  if (!metric) return null;

  return (
    <div className={cn("spotlight rounded-2xl border border-line bg-surface p-5 shadow-card transition-shadow duration-300 hover:shadow-lift", className)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-accent-soft text-accent">
            <BarChart3 className="size-5" />
          </span>
          <div>
            <h2 className="font-display text-lg leading-tight font-semibold tracking-tight">{title}</h2>
            <p className="text-xs text-muted">Last {KPI_PERIODS[period]} days</p>
          </div>
        </div>
        <div role="tablist" aria-label="Period" className="flex rounded-xl border border-line bg-paper p-0.5">
          {PERIODS.map((p) => (
            <button
              key={p}
              type="button"
              role="tab"
              aria-selected={p === period}
              onClick={() => {
                setPeriod(p);
                setHover(null);
              }}
              className={cn("relative rounded-[10px] px-2.5 py-1 text-xs font-medium transition-colors", p === period ? "text-ink" : "text-muted hover:text-ink", focusRing)}
            >
              {p === period && (
                <motion.span layoutId={`${uid}-period`} className="absolute inset-0 rounded-[10px] bg-surface shadow-card" transition={{ type: "spring", stiffness: 420, damping: 34 }} />
              )}
              <span className="relative tabular-nums">{p}</span>
            </button>
          ))}
        </div>
      </div>

      <div role="tablist" aria-label="What to chart" className="mt-4 grid grid-cols-3 gap-2">
        {metrics.map((m) => {
          const d = m.data[period];
          const active = m.key === metric.key;
          return (
            <button
              key={m.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setMetricKey(m.key);
                setHover(null);
              }}
              className={cn(
                "relative min-w-0 rounded-xl border px-2.5 py-2.5 text-left transition-colors",
                active ? "border-line" : "border-transparent hover:bg-accent-soft/40",
                focusRing,
              )}
            >
              {active && <motion.span layoutId={`${uid}-metric`} className="absolute inset-0 rounded-xl bg-paper" transition={{ type: "spring", stiffness: 380, damping: 32 }} />}
              <span className="relative flex items-center gap-1.5 text-[11px] font-medium text-muted">
                <span className={cn("size-1.5 shrink-0 rounded-full", TONES[m.tone].dot)} />
                <span className="truncate">{m.label}</span>
              </span>
              <span className="relative mt-1 block truncate font-display text-base font-semibold tracking-tight tabular-nums sm:text-lg">
                <CountUp value={sum(d.series)} format={m.format} />
              </span>
              <span className="relative mt-1 block">
                <DeltaBadge delta={d.delta} upIsGood={m.upIsGood} size="xs" />
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-3 rounded-xl border border-line p-3">
        <div className="flex h-5 items-center justify-between">
          <span className="text-xs font-medium text-muted">{metric.label}, day by day</span>
          <span className="text-[11px] text-muted/80">vs the {KPI_PERIODS[period]} days before</span>
        </div>

        <div
          ref={chartRef}
          tabIndex={0}
          role="img"
          aria-label={`${metric.label} over the last ${KPI_PERIODS[period]} days. Use the arrow keys to read each day.`}
          onPointerMove={onPointer}
          onPointerDown={onPointer}
          onPointerLeave={() => setHover(null)}
          onKeyDown={onKey}
          onBlur={() => setHover(null)}
          className={cn("relative mt-2 h-[120px] w-full cursor-crosshair touch-none rounded-lg", tone.text, focusRing)}
        >
          {empty && <p className="absolute inset-0 grid place-items-center text-sm text-muted">Nothing recorded in these days yet</p>}
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
            <defs>
              <linearGradient id={`${uid}-fill`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="currentColor" stopOpacity={0.22} />
                <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
              </linearGradient>
              <clipPath id={`${uid}-reveal`}>
                <motion.rect key={`clip-${chartKey}`} x={-4} y={-10} height={H + 20} initial={{ width: 0 }} animate={{ width: W + 8 }} transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }} />
              </clipPath>
            </defs>
            {[0.25, 0.5, 0.75].map((g) => (
              <line key={g} x1={0} x2={W} y1={H * g} y2={H * g} strokeDasharray="3 5" vectorEffect="non-scaling-stroke" className="stroke-line" />
            ))}
            <motion.path
              key={`area-${chartKey}`}
              d={area}
              fill={`url(#${uid}-fill)`}
              clipPath={`url(#${uid}-reveal)`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.6, delay: 0.15 }}
            />
            <path
              key={`line-${chartKey}`}
              d={line}
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              clipPath={`url(#${uid}-reveal)`}
            />
          </svg>

          <AnimatePresence>
            {hp && hover !== null && (
              <motion.div key="crosshair" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }} className="pointer-events-none absolute inset-0">
                <div className="absolute top-0 bottom-0 w-px bg-line" style={{ left: `${hxPct}%` }} />
                <div className={cn("absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-surface", tone.ring)} style={{ left: `${hxPct}%`, top: `${hyPct}%` }} />
                <div
                  className="absolute -translate-x-1/2 rounded-lg border border-line bg-surface/95 px-2 py-1 whitespace-nowrap shadow-lift backdrop-blur"
                  style={{ left: `${Math.min(Math.max(hxPct, 16), 84)}%`, top: hyPct < 50 ? undefined : 0, bottom: hyPct < 50 ? 0 : undefined }}
                >
                  <p className="text-[10px] leading-3 text-muted">{dateAt(hover)}</p>
                  <p className="text-xs font-semibold text-ink tabular-nums">{formatValue(series[hover] ?? 0, metric.format)}</p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="mt-2 flex justify-between text-[10px] text-muted/80 tabular-nums">
          <span>{dateAt(0)}</span>
          <span>{dateAt(Math.floor((series.length - 1) / 2))}</span>
          <span>{dateAt(series.length - 1)}</span>
        </div>
      </div>
    </div>
  );
}

export default KpiStatCard;

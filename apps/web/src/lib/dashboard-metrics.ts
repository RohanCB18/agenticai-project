// Daily series for the dashboard's KPI card: udhaar given, money collected and sales, by Indian
// date, for the last 7, 30 and 90 days, each with its change against the period before it.

export type KpiPeriod = "7D" | "30D" | "90D";
export const KPI_PERIODS: Record<KpiPeriod, number> = { "7D": 7, "30D": 30, "90D": 90 };
/** Enough history for the longest period and the one before it. */
export const KPI_HISTORY_DAYS = 2 * KPI_PERIODS["90D"];

export type LedgerPoint = { kind: string; amount_paise: number | string; created_at: string };
export type KpiSeries = { series: number[]; delta: number };
export type KpiMetricData = Record<KpiPeriod, KpiSeries>;

const DAY = 86_400_000;
const IST = 5.5 * 60 * 60 * 1000;

/** Days since the epoch on the Indian calendar, so a sale at 11 pm IST counts on that day. */
const istDay = (ms: number) => Math.floor((ms + IST) / DAY);

/**
 * Rupees per day for one ledger kind. series[last] is today. delta is the period's total against
 * the period just before it, in percent (0 when there was nothing before to compare with).
 */
export function kpiSeries(entries: LedgerPoint[], kind: string, now: number): KpiMetricData {
  const today = istDay(now);
  const byDay = new Map<number, number>();
  for (const e of entries) {
    if (e.kind !== kind) continue;
    const day = istDay(Date.parse(e.created_at));
    if (today - day < 0 || today - day >= KPI_HISTORY_DAYS) continue;
    byDay.set(day, (byDay.get(day) ?? 0) + Number(e.amount_paise) / 100);
  }
  const span = (from: number, days: number) => Array.from({ length: days }, (_, i) => byDay.get(from + i) ?? 0);

  const out = {} as KpiMetricData;
  for (const [period, days] of Object.entries(KPI_PERIODS) as [KpiPeriod, number][]) {
    const series = span(today - days + 1, days);
    const before = span(today - 2 * days + 1, days);
    const total = series.reduce((a, b) => a + b, 0);
    const previous = before.reduce((a, b) => a + b, 0);
    const delta = previous > 0 ? ((total - previous) / previous) * 100 : 0;
    out[period] = { series, delta: Math.round(delta * 10) / 10 };
  }
  return out;
}

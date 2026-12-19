import { describe, expect, it } from "vitest";
import { kpiSeries } from "./dashboard-metrics";

// 5 Dec 2026, 14:00 IST.
const NOW = Date.parse("2026-12-05T08:30:00Z");
const at = (iso: string) => ({ created_at: iso });

describe("kpiSeries", () => {
  it("buckets rupees by Indian date, today last", () => {
    const data = kpiSeries(
      [
        { kind: "sale", amount_paise: 45000, ...at("2026-12-05T03:00:00Z") }, // today
        { kind: "sale", amount_paise: 5000, ...at("2026-12-04T19:00:00Z") }, // 00:30 IST today
        { kind: "sale", amount_paise: 10000, ...at("2026-12-04T17:00:00Z") }, // 22:30 IST yesterday
        { kind: "credit_given", amount_paise: 99900, ...at("2026-12-05T03:00:00Z") }, // other kind
      ],
      "sale",
      NOW,
    );
    expect(data["7D"].series).toHaveLength(7);
    expect(data["7D"].series.at(-1)).toBe(500);
    expect(data["7D"].series.at(-2)).toBe(100);
    expect(data["90D"].series).toHaveLength(90);
  });

  it("compares the period with the one before it", () => {
    const data = kpiSeries(
      [
        { kind: "payment_received", amount_paise: 30000, ...at("2026-12-04T06:00:00Z") }, // this week
        { kind: "payment_received", amount_paise: 20000, ...at("2026-11-26T06:00:00Z") }, // the week before
      ],
      "payment_received",
      NOW,
    );
    expect(data["7D"].delta).toBe(50);
  });

  it("reports no change when there is nothing to compare with", () => {
    const data = kpiSeries([{ kind: "sale", amount_paise: 100, ...at("2026-12-05T06:00:00Z") }], "sale", NOW);
    expect(data["30D"].delta).toBe(0);
  });
});

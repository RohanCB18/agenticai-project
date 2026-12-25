import Link from "next/link";
import { MessageCircle, ScanBarcode, Search } from "lucide-react";
import { button } from "@/components/ui/kit";
import type { Activity } from "@/lib/activity";
import type { KpiMetricData } from "@/lib/dashboard-metrics";
import { lastPaid, type Owing, type RestockRow, type ShelfItem, stockSentence, todaySlips, topUp, usualDay } from "@/lib/today";
import { ActivityFeed } from "./activity-feed";
import { SearchButton } from "./ask-button";
import { ChannelCard } from "./channel-card";
import { MoneyChart } from "./money-chart";
import { Shelf } from "./shelf";
import { AutoRefresh } from "./shop/auto-refresh";
import { TodayBoard } from "./today-board";
import { UdhaarList } from "./udhaar-list";

type Channel = { configured: boolean; linkedAs: string | null };

export type KhataViewProps = {
  shopName: string;
  now: number;
  sales: KpiMetricData;
  collected: KpiMetricData;
  given: KpiMetricData;
  owing: Owing[];
  /** Lowest first. */
  shelf: ShelfItem[];
  /** The latest restock questions, and what the restock agent is working on. */
  restock: RestockRow[];
  activity: Activity[];
  telegram: Channel;
  whatsapp: Channel | null;
};

/** The dashboard as it looks; page.tsx reads the shop's books for it. */
export function KhataView({ shopName, now, sales, collected, given, owing, shelf, restock, activity, telegram, whatsapp }: KhataViewProps) {
  // The month's series ends with today.
  const today = (metric: KpiMetricData) => Math.round((metric["30D"].series.at(-1) ?? 0) * 100);
  const usual = usualDay(sales["30D"].series);

  return (
    <>
      <AutoRefresh every={8000} />
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <h1 className="mr-auto font-display text-2xl leading-tight font-semibold">{shopName}</h1>
        <SearchButton className="hidden h-10 w-64 items-center gap-2 rounded-xl bg-surface px-3 text-[15px] text-muted outline-none transition-shadow hover:shadow-lift focus-visible:ring-2 focus-visible:ring-accent lg:flex">
          <Search className="size-4 shrink-0" /> <span className="truncate">Ask Munshi anything</span>
          <kbd className="ml-auto shrink-0 rounded bg-paper px-1.5 font-sans text-xs">Ctrl K</kbd>
        </SearchButton>
        <Link href="/dashboard/counter" className={button({ variant: "secondary" })}>
          <ScanBarcode className="size-4" /> New bill
        </Link>
        <Link href="/chat" className={button({ className: "max-md:hidden" })}>
          <MessageCircle className="size-4" /> Talk to Munshi
        </Link>
      </header>

      <TodayBoard
        date={new Date(now).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long" })}
        soldPaise={today(sales)}
        collectedPaise={today(collected)}
        givenPaise={today(given)}
        usualPaise={usual === null ? null : Math.round(usual * 100)}
        slips={todaySlips({ restock, shelf, owing, now, chatApp: [telegram.linkedAs && "Telegram", whatsapp?.linkedAs && "WhatsApp"].filter(Boolean).join(" and ") || undefined })}
      />

      {shelf.length > 0 ? (
        <Shelf
          goods={shelf.map((p) => ({
            id: p.id,
            name: p.name,
            aliases: p.aliases,
            unit: p.unit,
            stock: p.stock,
            fill: p.fill,
            low: p.stock <= p.alertAt,
            about: stockSentence(p),
            ask: `${p.name} ${topUp(p)} ${p.unit} mangwao`,
          }))}
        />
      ) : (
        <section className="rounded-2xl bg-surface px-5 py-5" aria-label="Your shelf">
          <h2 className="font-display text-lg font-semibold">Your shelf is empty</h2>
          <p className="text-muted">Send Munshi a photo of a supplier bill, and the goods on it appear here.</p>
        </section>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          <MoneyChart
            now={now}
            metrics={[
              { key: "sale", label: "Sales", color: "#2f55d4", upIsGood: true, data: sales },
              { key: "collected", label: "Collected", color: "#12a06f", upIsGood: true, data: collected },
              { key: "udhaar", label: "Udhaar given", color: "#a11a31", upIsGood: false, data: given },
            ]}
          />

          <section className="overflow-hidden rounded-2xl bg-surface" aria-label="What Munshi did">
            <h2 className="px-4 pt-3.5 pb-1 font-display text-lg font-semibold sm:px-5">What Munshi did</h2>
            {activity.length > 0 ? <ActivityFeed items={activity} now={now} /> : <p className="px-5 pb-5 text-muted">Bills, payment links and deliveries show up here as they happen.</p>}
          </section>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <UdhaarList rows={owing.map((o) => ({ id: o.id, name: o.name, owedPaise: o.owedPaise, paid: lastPaid(o, now) }))} />
          <ChannelCard channel="telegram" {...telegram} />
          {whatsapp && <ChannelCard channel="whatsapp" {...whatsapp} />}
        </div>
      </div>
    </>
  );
}

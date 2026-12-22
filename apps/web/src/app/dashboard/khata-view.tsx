import Link from "next/link";
import { MessageCircle, ScanBarcode, Search } from "lucide-react";
import { GoodsPicture } from "@/components/ui/goods-picture";
import { button } from "@/components/ui/kit";
import { NumberTicker } from "@/components/ui/motion";
import type { Activity } from "@/lib/activity";
import type { KpiMetricData } from "@/lib/dashboard-metrics";
import { ActivityFeed } from "./activity-feed";
import { AskButton, SearchButton } from "./ask-button";
import { ChannelCard } from "./channel-card";
import { MoneyChart } from "./money-chart";
import { AutoRefresh } from "./shop/auto-refresh";

type Channel = { configured: boolean; linkedAs: string | null };

export type KhataViewProps = {
  shopName: string;
  now: number;
  sales: KpiMetricData;
  collected: KpiMetricData;
  given: KpiMetricData;
  owing: { id: string; name: string; owedPaise: number }[];
  /** Lowest first. fill: 1 is three times the alert level. */
  shelf: { id: string; name: string; aliases: string[]; unit: string; stock: number; alertAt: number; fill: number }[];
  activity: Activity[];
  telegram: Channel;
  whatsapp: Channel | null;
};

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => [...w][0] ?? "")
    .slice(0, 2)
    .join("")
    .toUpperCase();

const amount = (n: number) => Number(n.toFixed(2));

/** The dashboard as it looks; page.tsx reads the shop's books for it. */
export function KhataView({ shopName, now, sales, collected, given, owing, shelf, activity, telegram, whatsapp }: KhataViewProps) {
  const totalUdhaar = owing.reduce((sum, b) => sum + b.owedPaise, 0);
  const low = shelf.filter((p) => p.stock <= p.alertAt);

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

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_330px]">
        <div className="flex min-w-0 flex-col gap-4">
          <MoneyChart
            now={now}
            metrics={[
              { key: "sale", label: "Sales", color: "var(--accent)", upIsGood: true, data: sales },
              { key: "collected", label: "Collected", color: "var(--success)", upIsGood: true, data: collected },
              { key: "udhaar", label: "Udhaar given", color: "var(--bahi)", upIsGood: false, data: given },
            ]}
          />

          <section className="rounded-2xl bg-surface" aria-label="Stock running lowest">
            <div className="flex items-center justify-between gap-3 px-4 pt-3.5 sm:px-5">
              <h2 className="font-display text-lg font-semibold">{low.length ? `${low.length} to reorder` : "Lowest on the shelf"}</h2>
              <AskButton ask="Jo kam hai uska order Sharma Traders se mangwao" className={button({ variant: "secondary", size: "sm" })}>
                Get a quote
              </AskButton>
            </div>
            <ul className="no-scrollbar flex gap-2 overflow-x-auto px-3 pt-2 pb-4 sm:px-4">
              {shelf.slice(0, 8).map((p) => {
                const out = p.stock <= p.alertAt;
                return (
                  <li key={p.id} className="flex w-[104px] shrink-0 flex-col items-center px-1 text-center">
                    <GoodsPicture name={p.name} aliases={p.aliases} size={52} />
                    <span className="mt-1 line-clamp-1 w-full text-[15px] leading-snug font-medium">{p.name}</span>
                    <span className={out ? "text-sm font-semibold text-danger" : "text-sm text-muted"}>
                      {amount(p.stock)} {p.unit} left
                    </span>
                    <span className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-paper">
                      <span className={`block h-full rounded-full ${out ? "bg-danger" : "bg-success"}`} style={{ width: `${Math.min(100, Math.max(5, p.fill * 100))}%` }} />
                    </span>
                  </li>
                );
              })}
              {shelf.length === 0 && <li className="px-1 pb-1 text-muted">No products yet. Send Munshi a photo of a supplier bill.</li>}
            </ul>
          </section>

          <section className="overflow-hidden rounded-2xl bg-surface" aria-label="What Munshi did">
            <h2 className="px-4 pt-3.5 pb-1 font-display text-lg font-semibold sm:px-5">What Munshi did</h2>
            {activity.length > 0 ? <ActivityFeed items={activity} now={now} /> : <p className="px-5 pb-5 text-muted">Bills, payment links and deliveries show up here as they happen.</p>}
          </section>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <section className="overflow-hidden rounded-2xl bg-surface" aria-label="Who owes you">
            <div className="border-b border-line px-5 pt-3 pb-3">
              <h2 className="text-[15px] text-muted">
                Udhaar to collect{owing.length > 0 && ` from ${owing.length} customer${owing.length === 1 ? "" : "s"}`}
              </h2>
              <NumberTicker value={totalUdhaar} kind="inr" className="font-display text-[40px] leading-none font-bold text-bahi" />
            </div>
            {owing.length > 0 ? (
              <ul className="ledger-margin">
                {owing.slice(0, 8).map((b) => (
                  <li key={b.id} className="border-b border-line/80 last:border-0">
                    <AskButton
                      ask={`${b.name} ko payment link bhejo`}
                      label={`Ask Munshi to send ${b.name} a payment link`}
                      className="group grid h-12 w-full grid-cols-[3.75rem_1fr_auto] items-center pr-5 text-left outline-none hover:bg-accent-soft/60 focus-visible:bg-accent-soft"
                    >
                      <span className="text-center font-semibold text-bahi">{initials(b.name)}</span>
                      <span className="truncate pl-3 font-medium">{b.name}</span>
                      <span className="relative grid justify-items-end">
                        <NumberTicker value={b.owedPaise} kind="inr" className="col-start-1 row-start-1 font-semibold transition-opacity group-hover:opacity-0 group-focus-visible:opacity-0" />
                        <span className="col-start-1 row-start-1 self-center font-medium text-accent opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">Send link</span>
                      </span>
                    </AskButton>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-5 text-muted">Nobody owes you anything. Say &ldquo;Ramesh ne 450 ka saaman liya&rdquo; to add an entry.</p>
            )}
          </section>

          <ChannelCard channel="telegram" {...telegram} />
          {whatsapp && <ChannelCard channel="whatsapp" {...whatsapp} />}
        </div>
      </div>
    </>
  );
}

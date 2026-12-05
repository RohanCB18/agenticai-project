import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { HandCoins, History, MessageCircle, PackageSearch, ScanBarcode, Users } from "lucide-react";
import { defaultAlertLevel } from "@munshi/agents";
import { formatINR } from "@munshi/db";
import { Badge, Card, CardHeader, EmptyState, Loading, PageHeader, StatCard, button } from "@/components/ui/kit";
import { KpiStatCard } from "@/components/ui/kpi-stat-card";
import { NumberTicker, Stagger, StaggerItem } from "@/components/ui/motion";
import { describeActivity } from "@/lib/activity";
import { getCurrentMerchant } from "@/lib/auth";
import { KPI_HISTORY_DAYS, kpiSeries } from "@/lib/dashboard-metrics";
import { createClient } from "@/lib/supabase/server";
import { ActivityFeed } from "./activity-feed";
import { ChannelCard } from "./channel-card";

export default function DashboardPage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-4 py-8 sm:px-8 sm:py-10">
      <Suspense fallback={<Loading>Opening your books…</Loading>}>
        <Books />
      </Suspense>
    </main>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => [...w][0] ?? "")
    .slice(0, 2)
    .join("")
    .toUpperCase();

/** The request's clock, read once so the charts and the feed agree on "today". */
const requestTime = () => Date.now();

async function Books() {
  // The Supabase client checks token expiry with Date.now(), so render at request time.
  await connection();
  const merchant = await getCurrentMerchant();
  const supabase = await createClient();
  const now = requestTime();
  const since = new Date(now - (KPI_HISTORY_DAYS + 1) * 86_400_000).toISOString();
  const [{ data: balances }, { data: lowStock }, { data: links }, { data: ledger }, { data: audit }, { data: customers }] = await Promise.all([
    supabase
      .from("customer_balances")
      .select("customer_id, name, outstanding_paise, last_credit_at")
      .gt("outstanding_paise", 0)
      .order("outstanding_paise", { ascending: false }),
    supabase.from("products").select("id, name, unit, stock_qty, reorder_level"),
    supabase.from("channel_links").select("channel, external_user_id, profile_name"),
    supabase.from("ledger_entries").select("kind, amount_paise, created_at").gte("created_at", since).limit(10_000),
    supabase.from("audit_log").select("id, actor, action, details, created_at").order("created_at", { ascending: false }).limit(40),
    supabase.from("customers").select("id, name"),
  ]);
  const customerName = (id: unknown) => customers?.find((c) => c.id === id)?.name;
  const activity = (audit ?? []).map((row) => describeActivity(row, customerName));
  const entries = ledger ?? [];

  const linkedAs = (channel: "telegram" | "whatsapp") => {
    const link = links?.find((l) => l.channel === channel);
    if (!link) return null;
    if (channel === "whatsapp") return "+" + link.external_user_id.replace(/^(\d{2})(\d+)(\d{4})$/, (_: string, cc: string, mid: string, end: string) => `${cc} ${"•".repeat(mid.length)}${end}`);
    return link.profile_name ?? "your Telegram";
  };

  const totalUdhaar = (balances ?? []).reduce((sum, b) => sum + Number(b.outstanding_paise), 0);
  const largest = Math.max(1, ...(balances ?? []).map((b) => Number(b.outstanding_paise)));
  // The owner's alert level, or Munshi's default for the unit: the same as the restock asks.
  const reorder = (lowStock ?? []).filter((p) => Number(p.stock_qty) <= Number(p.reorder_level ?? defaultAlertLevel(p.unit)));
  const hour = Number(new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: false }));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  return (
    <>
      <PageHeader
        eyebrow={`${greeting} · Khata`}
        title={merchant.shopName}
        description="Everything Munshi has written down for you, as of right now."
        actions={
          <>
            <Link href="/dashboard/counter" className={button({ variant: "secondary" })}>
              <ScanBarcode className="size-4" /> Counter
            </Link>
            <Link href="/chat" className={button()}>
              <MessageCircle className="size-4" /> Talk to Munshi
            </Link>
          </>
        }
      />

      <section className="grid animate-rise gap-4 [animation-delay:80ms] sm:grid-cols-3">
        <StatCard
          label="Udhaar to collect"
          value={<NumberTicker value={totalUdhaar} kind="inr" />}
          hint={`from ${balances?.length ?? 0} customer${balances?.length === 1 ? "" : "s"}`}
          icon={<HandCoins />}
          className="sm:col-span-2"
        />
        <StatCard
          label="Items to reorder"
          value={<NumberTicker value={reorder.length} />}
          hint={reorder.map((p) => p.name).join(", ") || "Stock is healthy"}
          icon={<PackageSearch />}
          tone={reorder.length ? "warn" : "success"}
        />
      </section>

      <KpiStatCard
        className="animate-rise [animation-delay:120ms]"
        title="Money in and out"
        endDate={now}
        metrics={[
          { key: "sale", label: "Sales", format: "inr", tone: "accent", data: kpiSeries(entries, "sale", now) },
          { key: "collected", label: "Collected", format: "inr", tone: "success", data: kpiSeries(entries, "payment_received", now) },
          { key: "udhaar", label: "Udhaar given", format: "inr", tone: "warn", upIsGood: false, data: kpiSeries(entries, "credit_given", now) },
        ]}
      />

      <section className="grid animate-rise gap-4 [animation-delay:160ms] sm:grid-cols-2">
        <ChannelCard channel="telegram" configured={Boolean(process.env.TELEGRAM_BOT_TOKEN)} linkedAs={linkedAs("telegram")} />
        {/* WhatsApp shares the same core but needs a Meta app; the card appears once its keys are set. */}
        {process.env.WHATSAPP_TOKEN && <ChannelCard channel="whatsapp" configured linkedAs={linkedAs("whatsapp")} />}
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card className="animate-rise [animation-delay:240ms]">
          <CardHeader
            icon={<Users />}
            title="Who owes you"
            description="Biggest balances first"
            action={balances && balances.length > 0 ? <Badge tone="accent">{balances.length} open</Badge> : undefined}
          />
          {balances && balances.length > 0 ? (
            <Stagger as="ul" className="divide-y divide-line border-t border-line">
              {balances.map((b, i) => {
                const owed = Number(b.outstanding_paise);
                return (
                  <StaggerItem as="li" key={b.customer_id} className="group flex items-center gap-4 px-5 py-3.5 transition-colors hover:bg-accent-soft/30">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-semibold text-accent transition-transform duration-300 group-hover:scale-110">{initials(b.name)}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{b.name}</p>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line/70">
                        <div
                          className="h-full origin-left animate-grow rounded-full [background-image:linear-gradient(90deg,var(--accent),var(--accent-2))]"
                          style={{ width: `${Math.max(4, (owed / largest) * 100)}%`, animationDelay: `${300 + i * 70}ms` }}
                        />
                      </div>
                    </div>
                    <span className="shrink-0 font-mono font-medium tabular-nums">{formatINR(owed)}</span>
                  </StaggerItem>
                );
              })}
            </Stagger>
          ) : (
            <div className="px-5 pb-5">
              <EmptyState icon={<HandCoins />} title="Nobody owes you anything right now">
                Say &ldquo;Ramesh took ₹450 on credit&rdquo; to add an entry.
              </EmptyState>
            </div>
          )}
        </Card>

        <Card className="animate-rise overflow-hidden [animation-delay:320ms]">
          <CardHeader icon={<History />} title="What Munshi did" description="Bills, payments, orders and deliveries, newest first" />
          <div className="border-t border-line">
            {activity.length > 0 ? (
              <ActivityFeed items={activity} now={now} />
            ) : (
              <div className="p-5">
                <EmptyState icon={<History />} title="Nothing yet">
                  Bills, payment links and deliveries will show up here as they happen.
                </EmptyState>
              </div>
            )}
          </div>
        </Card>
      </div>
    </>
  );
}

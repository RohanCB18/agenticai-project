import { connection } from "next/server";
import { Suspense } from "react";
import { defaultAlertLevel } from "@munshi/agents";
import { Loading } from "@/components/ui/kit";
import { describeActivity } from "@/lib/activity";
import { getCurrentMerchant } from "@/lib/auth";
import { KPI_HISTORY_DAYS, kpiSeries } from "@/lib/dashboard-metrics";
import { createClient } from "@/lib/supabase/server";
import { type ComingOrder, comingIn, pacePerDay, type RestockRow, type SaleMovement } from "@/lib/today";
import { KhataView } from "./khata-view";

export default function DashboardPage() {
  return (
    <main className="mx-auto flex w-full max-w-[1320px] flex-1 flex-col gap-4 px-4 py-4 sm:px-6">
      <Suspense fallback={<Loading>Opening your books…</Loading>}>
        <Books />
      </Suspense>
    </main>
  );
}

/** The request's clock, read once so the charts and the feed agree on "today". */
const requestTime = () => Date.now();

async function Books() {
  // The Supabase client checks token expiry with Date.now(), so render at request time.
  await connection();
  const merchant = await getCurrentMerchant();
  const supabase = await createClient();
  const now = requestTime();
  const since = new Date(now - (KPI_HISTORY_DAYS + 1) * 86_400_000).toISOString();
  const monthAgo = new Date(now - 30 * 86_400_000).toISOString();
  const [{ data: balances }, { data: products }, { data: links }, { data: ledger }, { data: audit }, { data: customers }, { data: sold }, { data: orders }, { data: restock }] = await Promise.all([
    supabase.from("customer_balances").select("customer_id, name, outstanding_paise, last_credit_at, last_payment_at").gt("outstanding_paise", 0).order("outstanding_paise", { ascending: false }),
    supabase.from("products").select("id, name, aliases, unit, stock_qty, reorder_level"),
    supabase.from("channel_links").select("channel, external_user_id, profile_name"),
    supabase.from("ledger_entries").select("kind, amount_paise, created_at").gte("created_at", since).limit(10_000),
    supabase.from("audit_log").select("id, actor, action, details, created_at").order("created_at", { ascending: false }).limit(40),
    supabase.from("customers").select("id, name"),
    supabase.from("stock_movements").select("product_id, delta, created_at").eq("reason", "sale").gte("created_at", monthAgo).order("created_at", { ascending: false }).limit(5_000),
    supabase.from("supplier_orders").select("status, created_at, lines").eq("status", "confirmed").order("created_at", { ascending: false }).limit(10),
    supabase.from("approvals").select("id, status, summary, payload, amount_paise, created_at, expires_at").eq("action", "purchase_order").order("created_at", { ascending: false }).limit(8),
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

  const pace = pacePerDay((sold ?? []) as SaleMovement[], now);
  const coming = comingIn((orders ?? []) as ComingOrder[], (products ?? []).map((p) => ({ id: p.id, name: p.name, aliases: p.aliases ?? [] })), now);
  // How full each item is against the owner's alert level (or Munshi's default for the unit), lowest first.
  const shelf = (products ?? [])
    .map((p) => {
      const alertAt = Number(p.reorder_level ?? defaultAlertLevel(p.unit));
      const stock = Number(p.stock_qty);
      const perDay = pace.get(p.id) ?? 0;
      return {
        id: p.id,
        name: p.name,
        aliases: p.aliases ?? [],
        unit: p.unit,
        stock,
        alertAt,
        fill: alertAt > 0 ? stock / (alertAt * 3) : 1,
        perDay,
        daysLeft: perDay > 0 ? Math.max(0, stock) / perDay : null,
        coming: coming.get(p.id) ?? 0,
      };
    })
    .sort((a, b) => a.fill - b.fill);

  return (
    <KhataView
      shopName={merchant.shopName}
      now={now}
      sales={kpiSeries(entries, "sale", now)}
      collected={kpiSeries(entries, "payment_received", now)}
      given={kpiSeries(entries, "credit_given", now)}
      owing={(balances ?? []).map((b) => ({ id: b.customer_id, name: b.name, owedPaise: Number(b.outstanding_paise), lastPaidAt: b.last_payment_at, lastCreditAt: b.last_credit_at }))}
      shelf={shelf}
      restock={(restock ?? []) as RestockRow[]}
      activity={activity}
      telegram={{ configured: Boolean(process.env.TELEGRAM_BOT_TOKEN), linkedAs: linkedAs("telegram") }}
      // WhatsApp shares the same core but needs a Meta app; the card appears once its keys are set.
      whatsapp={process.env.WHATSAPP_TOKEN ? { configured: true, linkedAs: linkedAs("whatsapp") } : null}
    />
  );
}

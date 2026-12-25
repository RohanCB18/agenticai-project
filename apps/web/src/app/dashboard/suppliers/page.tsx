import { connection } from "next/server";
import { Suspense } from "react";
import { ArrowUpRight, Clock, Truck } from "lucide-react";
import { paidByWords } from "@munshi/agents";
import { formatINR } from "@munshi/db";
import { Badge, Card, CardHeader, EmptyState, Loading, PageHeader, button } from "@/components/ui/kit";
import { Stagger, StaggerItem } from "@/components/ui/motion";
import { type PaymentStatus, type SupplierPayment, SupplierPaymentCard } from "@/components/ui/supplier-payment-card";
import { getCurrentMerchant } from "@/lib/auth";
import { payoutsConfigured } from "@/lib/cashfree-payouts";
import { createSupabaseKhataStore } from "@/lib/khata-store";
import { orderedGoods } from "@/lib/ordered-goods";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { maskedAccount, reconcilePayouts } from "@/lib/supplier-payouts";
import { AskButton } from "../ask-button";
import { stopPayouts } from "./actions";
import { PayoutAccountForm } from "./payout-account-form";

export default function SuppliersPage() {
  return (
    <main className="mx-auto flex w-full max-w-[1100px] flex-1 flex-col gap-4 px-4 py-4 sm:px-6">
      <Suspense fallback={<Loading>Opening your suppliers…</Loading>}>
        <Suppliers />
      </Suspense>
    </main>
  );
}

const STATUS_LABEL: Record<string, string> = { pending: "Waiting for you to pay", success: "Paid", failed: "Not paid", reversed: "Returned" };
/** A Payouts transfer that is pending is already on its way from the balance: nothing for the owner to do. */
const statusLabel = (status: string, provider: string | null) => (status === "pending" && provider === "payouts" ? "On its way" : (STATUS_LABEL[status] ?? status));
/** Where a Cashfree payment stands, in the payment card's words. */
const statusOf = (status: string, provider: string | null): PaymentStatus =>
  status === "success" ? "paid" : status === "pending" ? (provider === "payouts" ? "paying" : "waiting") : status === "reversed" ? "returned" : "failed";

/** The first moment of this month in India, as an ISO time. */
function monthStartInIndia(now = new Date()): string {
  const IST = 5.5 * 3_600_000;
  const here = new Date(now.getTime() + IST);
  return new Date(Date.UTC(here.getUTCFullYear(), here.getUTCMonth(), 1) - IST).toISOString();
}

async function Suppliers() {
  await connection();
  const merchant = await getCurrentMerchant();
  // Payment pages still waiting: ask Cashfree first, so the list below is what really happened.
  if (process.env.CASHFREE_CLIENT_ID) {
    await reconcilePayouts(createAdminClient(), merchant.id).catch((error: unknown) =>
      console.error("[munshi] payout check failed:", error instanceof Error ? error.message : error),
    );
  }
  const balance = payoutsConfigured();
  const supabase = await createClient();
  const [{ data: suppliers }, { data: payouts }, { data: given }, { data: thisMonth }] = await Promise.all([
    supabase
      .from("suppliers")
      .select("id, name, payout_vpa, payout_account_last4, payout_ifsc, beneficiary_status, beneficiary_verified, cashfree_beneficiary_id, cashfree_vendor_id")
      .order("name"),
    supabase
      .from("supplier_payouts")
      .select("id, amount_paise, status, status_description, utr, payment_url, provider, created_at, suppliers(name), supplier_orders(lines, status, order_ref)")
      .order("created_at", { ascending: false })
      .limit(10),
    // Money the owner gave a supplier themselves and told Munshi about. "webhook" entries are the payouts above.
    supabase
      .from("ledger_entries")
      .select("id, amount_paise, note, created_at, supplier_id")
      .eq("kind", "supplier_payment")
      .neq("source", "webhook")
      .not("supplier_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(10),
    // Every payment to a supplier this month: Cashfree ones are in the khata too, as "webhook" entries.
    supabase.from("ledger_entries").select("amount_paise").eq("kind", "supplier_payment").gte("created_at", monthStartInIndia()),
  ]);
  const nameOf = new Map((suppliers ?? []).map((s) => [s.id as string, s.name as string]));
  const payments = [...(payouts ?? []).map((p) => ({ ...p, by: null })), ...(given ?? []).map((g) => ({ ...g, by: paidByWords(g.note) }))]
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .slice(0, 10);
  const paidThisMonth = (thisMonth ?? []).reduce((sum, e) => sum + Number(e.amount_paise), 0);

  const entries: SupplierPayment[] = payments.map((p) => {
    const day = new Date(p.created_at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
    const amount = formatINR(Number(p.amount_paise));
    if (p.by !== null) {
      return {
        id: p.id,
        supplier: nameOf.get(p.supplier_id) ?? "Supplier",
        amount,
        day,
        how: "You paid this yourself",
        byHand: true,
        status: "paid",
        label: p.by === "outside Munshi" ? "Paid outside Munshi" : `Paid ${p.by}`,
        orderRef: null,
        goods: null,
        delivered: null,
        note: null,
      };
    }
    const supplier = (p.suppliers as unknown as { name: string } | null)?.name ?? "Supplier";
    const order = p.supplier_orders as unknown as { lines: unknown; status: string; order_ref: string | null } | null;
    const status = statusOf(p.status, p.provider);
    return {
      id: p.id,
      supplier,
      amount,
      day,
      how: p.provider === "payouts" ? "From your Cashfree balance" : "On a Cashfree payment page",
      byHand: false,
      status,
      label: statusLabel(p.status, p.provider),
      orderRef: order?.order_ref ?? null,
      goods: orderedGoods(order?.lines) || null,
      delivered: order ? order.status === "delivered" : null,
      note: p.utr ? `UTR ${p.utr}` : status === "failed" && p.status_description ? p.status_description : null,
      action:
        status === "waiting" && p.payment_url ? (
          <a href={p.payment_url} target="_blank" rel="noreferrer" className={button({ size: "sm" })}>
            Pay now <ArrowUpRight className="size-3.5" />
          </a>
        ) : status === "failed" ? (
          <AskButton ask={`${supplier} ko ${Number(p.amount_paise) / 100} rupaye payment kar do`} className={button({ variant: "secondary", size: "sm" })}>
            Try again
          </AskButton>
        ) : undefined,
    };
  });

  // Orders the shop hasn't paid for: without them, a list of payments reads as if an order were missing.
  const store = createSupabaseKhataStore(supabase, merchant.id, { source: "chat", actor: "owner" });
  const accounts = await Promise.all((suppliers ?? []).map(async (s) => ({ supplier: s.name as string, ...(await store.supplierAccount(s.name)) })));
  const unpaid = accounts.flatMap((a) => a.due.map((o) => ({ ...o, supplier: a.supplier }))).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  // Payment pages not paid yet: owed too, and paid with "Pay now" below, not a second time from here.
  const onPages = accounts.flatMap((a) => a.pages).reduce((sum, p) => sum + p.amountPaise, 0);
  // What was in each order, so a row says what the money is for.
  const { data: orders } = unpaid.length
    ? await supabase.from("supplier_orders").select("id, lines, status").in("id", unpaid.map((o) => o.id))
    : { data: [] };
  const orderOf = new Map((orders ?? []).map((o) => [o.id as string, { goods: orderedGoods(o.lines), delivered: o.status === "delivered" }]));
  const unpaidTotal = unpaid.reduce((sum, o) => sum + o.totalPaise, 0);

  return (
    <>
      <PageHeader eyebrow="Suppliers" title={merchant.shopName} description="Who Munshi can pay, and what it has paid. Every payment waits for your OK." />

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="flex min-w-0 flex-col gap-4">
      {unpaid.length > 0 && (
        <Card>
          <CardHeader icon={<Clock />} title={`${formatINR(unpaidTotal)} to pay`} description={`${unpaid.length} order${unpaid.length === 1 ? "" : "s"} not paid yet${onPages ? `. Another ${formatINR(onPages)} waits on a payment page below` : ""}`} />
          <ul className="divide-y divide-line border-t border-line">
            {unpaid.slice(0, 10).map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-4 px-5 py-3">
                <div className="min-w-0">
                  <p className="font-medium">{o.supplier}</p>
                  {orderOf.get(o.id)?.goods && <p className="text-pretty">{orderOf.get(o.id)?.goods}</p>}
                  <p className="text-sm text-muted">
                    {orderOf.get(o.id)?.delivered ? "Delivered, ordered " : "Ordered "}
                    {new Date(o.createdAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })}, order {o.orderRef}
                    {o.ofPaise ? `. Part paid, was ${formatINR(o.ofPaise)}` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-4">
                  <span className="text-lg font-semibold tabular-nums">{formatINR(o.totalPaise)}</span>
                  <AskButton ask={`${o.supplier} ko ${o.totalPaise / 100} rupaye payment kar do`} className={button({ size: "sm" })}>
                    Pay
                  </AskButton>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {entries.length > 0 && (
        <Card>
          <CardHeader title="Payments to suppliers" description="The last 10. Pick one to see where it stands." />
          <div className="px-5 pb-5">
            <SupplierPaymentCard payments={entries} toPayPaise={unpaidTotal} paidThisMonthPaise={paidThisMonth} />
          </div>
        </Card>
      )}

          {unpaid.length === 0 && payments.length === 0 && (
            <Card>
              <CardHeader title="No orders or payments yet" description="Order from a supplier by telling Munshi, like “Sharma Traders se 20 kg poha mangwao”. Orders and payments show up here." />
            </Card>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-4">
      <Card>
        <CardHeader icon={<Truck />} title="Who Munshi can pay" description="Only accounts you add here" />
        {suppliers && suppliers.length > 0 ? (
          <Stagger as="ul" className="divide-y divide-line border-t border-line">
            {suppliers.map((s) => {
              const account = s.cashfree_beneficiary_id || s.cashfree_vendor_id || (s.beneficiary_verified && s.payout_vpa) ? maskedAccount(s) : null;
              // Payouts pays from the balance; Easy Split is the page the owner pays when that can't.
              const ways = [balance && (s.cashfree_beneficiary_id || s.payout_vpa) ? "from balance" : null, s.cashfree_vendor_id ? "payment page" : null].filter(Boolean).join(" or ");
              return (
                <StaggerItem as="li" key={s.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-accent-soft/30">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-marigold text-lg font-bold text-bahi-deep">{[...s.name][0]?.toUpperCase()}</span>
                    <div className="min-w-0">
                      <p className="font-medium">{s.name}</p>
                      <p className="text-sm text-muted">
                        {account ? `${account}${s.payout_ifsc ? ` · ${s.payout_ifsc}` : ""} · pays ${ways || "after Cashfree checks it"}` : "No payout account"}
                      </p>
                    </div>
                  </div>
                  {s.beneficiary_verified ? (
                    <div className="flex items-center gap-2">
                      <Badge tone="success" dot>
                        Payments on
                      </Badge>
                      <form action={stopPayouts}>
                        <input type="hidden" name="supplierId" value={s.id} />
                        <button className={button({ variant: "ghost", size: "sm" })}>Stop payments</button>
                      </form>
                    </div>
                  ) : (
                    <Badge>Payments off</Badge>
                  )}
                </StaggerItem>
              );
            })}
          </Stagger>
        ) : (
          <div className="px-5 pb-5">
            <EmptyState icon={<Truck />} title="No suppliers yet">
              Add one below to pay them from chat, like &ldquo;Sharma Traders ko payment kar do&rdquo;.
            </EmptyState>
          </div>
        )}
      </Card>

          <PayoutAccountForm />
        </div>
      </div>
    </>
  );
}

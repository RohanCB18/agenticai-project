import type { Metadata } from "next";
import Link from "next/link";
import { after, connection } from "next/server";
import { Suspense } from "react";
import { Banknote, CheckCircle2, MapPin, ShoppingBag } from "lucide-react";
import { rupees } from "@/lib/counter-bill";
import { afterSaleRecorded, openStore, orderForBuyer } from "@/lib/online-shop";
import { orderNumber, trackOrder } from "@/lib/order-tracking";
import { aisleOf } from "@/lib/shop";
import { createAdminClient } from "@/lib/supabase/admin";
import { Confetti } from "@/components/ui/motion";
import { OrderTracking } from "@/components/ui/order-tracking";
import { cn } from "@/lib/utils";
import { WatchPayment } from "./watch-payment";

export const metadata: Metadata = { title: "Your order" };

export default function OrderPage({ params }: PageProps<"/shop/[slug]/order/[id]">) {
  return (
    <main className="mx-auto flex w-full max-w-lg flex-1 flex-col gap-4 px-4 py-8">
      <Suspense fallback={<p className="text-muted">Finding your order…</p>}>
        <Order params={params} />
      </Suspense>
    </main>
  );
}

/** When the page was asked for: the tracker compares it with the order's time. */
const requestTime = () => Date.now();

/** An online order as its customer sees it: paid or waiting, what's coming, and where. */
async function Order({ params }: { params: PageProps<"/shop/[slug]/order/[id]">["params"] }) {
  await connection();
  const { slug, id } = await params;
  const admin = createAdminClient();
  const store = await openStore(admin, slug, { evenClosed: true });
  const found = store ? await orderForBuyer(admin, store, id) : null;
  if (!store || !found) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-center">
        <span className="grid size-14 place-items-center rounded-2xl bg-accent-soft text-accent">
          <ShoppingBag className="size-7" />
        </span>
        <p className="font-display text-2xl font-semibold">We couldn&apos;t find that order</p>
        <p className="text-muted">Check the link, or ask the shop.</p>
      </div>
    );
  }
  // Coming back from Cashfree's page: this visit may be what records the payment.
  if (found.recorded) after(() => afterSaleRecorded(admin, store.merchantId, found.order.id));
  const { order } = found;
  const paid = order.status === "paid";
  const waiting = order.status === "open";
  const placedAt = new Date(order.placedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", day: "numeric", month: "short" });
  const tracking = trackOrder({ ...order, total: rupees(order.totalPaise) }, store.shopName, requestTime());
  // Long past the usual time: the heading agrees with the tracker, not with the moment it was placed.
  const late = paid && tracking?.live === false;

  return (
    <>
      <section className="relative animate-rise overflow-hidden rounded-3xl border border-line bg-surface p-6 text-center shadow-lift">
        <div
          aria-hidden
          className={cn("pointer-events-none absolute -top-24 left-1/2 size-72 -translate-x-1/2 rounded-full blur-3xl", paid ? "bg-success/20" : waiting ? "bg-accent/20" : "bg-danger/15")}
        />
        {paid && !late && <Confetti className="bottom-auto h-40" />}
        <p className={cn("relative text-6xl", paid ? "animate-float" : waiting ? "animate-pulse" : "")} aria-hidden>
          {late ? "🧺" : paid ? "🛵" : waiting ? "⏳" : "✖️"}
        </p>
        <h1 className="relative mt-3 font-display text-3xl font-bold tracking-tight">
          {late ? "Your order" : paid ? "Order placed!" : waiting ? "Waiting for your payment" : "This order was cancelled"}
        </h1>
        <p className="relative mt-1 text-muted">
          {late ? `From ${store.shopName}. It should have reached you by now.` : paid ? `${store.shopName} is packing it. It usually reaches you in about 30 minutes.` : waiting ? "Pay on Cashfree's page and this page updates by itself." : "Nothing was charged."}
        </p>
        {waiting && <WatchPayment slug={slug} orderId={order.id} payUrl={order.payUrl} totalPaise={order.totalPaise} />}
        {paid && (
          <p className="relative mt-4 inline-flex items-center gap-1.5 rounded-full bg-success-soft px-3.5 py-1.5 text-sm font-medium text-success">
            {order.method === "upi" ? <CheckCircle2 className="size-4" /> : <Banknote className="size-4" />}
            {order.method === "upi" ? "Paid by UPI" : "Cash on delivery"} · {rupees(order.totalPaise)}
          </p>
        )}
      </section>

      {tracking && (
        <OrderTracking
          className="animate-rise [animation-delay:80ms]"
          orderNumber={orderNumber(order.id)}
          placedOn={`Placed ${placedAt}`}
          total={rupees(order.totalPaise)}
          products={order.items.map((item) => ({ name: item.name, emoji: aisleOf(item.name).emoji }))}
          {...tracking}
        />
      )}

      <section className="animate-rise rounded-3xl border border-line bg-surface p-5 shadow-card [animation-delay:160ms]">
        <h2 className="font-semibold">
          {order.items.length} item{order.items.length === 1 ? "" : "s"} from {store.shopName}
        </h2>
        {!tracking && <p className="text-xs text-muted">Ordered {placedAt}</p>}
        <ul className="mt-3 divide-y divide-line">
          {order.items.map((item) => (
            <li key={item.productId} className="flex justify-between gap-3 py-2.5 text-sm">
              <span>
                {item.name} <span className="text-muted">× {Number(item.quantity.toFixed(3))} {item.unit}</span>
              </span>
              <span className="tabular-nums">{rupees(item.amountPaise)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-2 flex justify-between border-t border-dashed border-line pt-3 text-lg font-bold">
          <span>Total</span>
          <span className="tabular-nums">{rupees(order.totalPaise)}</span>
        </div>
        {order.address && (
          <p className="mt-4 flex items-start gap-2 rounded-2xl bg-paper px-3.5 py-3 text-sm">
            <MapPin className="mt-0.5 size-4 shrink-0 text-accent" />
            <span>
              {order.buyerName}, {order.address}
            </span>
          </p>
        )}
      </section>

      <Link
        href={`/shop/${slug}`}
        className="animate-rise rounded-2xl border border-accent/50 bg-surface px-4 py-3.5 text-center font-semibold text-accent shadow-card transition-colors [animation-delay:240ms] hover:bg-accent-soft"
      >
        Order more
      </Link>
    </>
  );
}

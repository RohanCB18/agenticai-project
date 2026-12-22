import Link from "next/link";
import { headers } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";
import QRCode from "qrcode";
import { Boxes, ShoppingBag } from "lucide-react";
import { defaultAlertLevel } from "@munshi/agents";
import { GoodsPicture } from "@/components/ui/goods-picture";
import { Badge, Card, CardHeader, EmptyState, Loading, PageHeader } from "@/components/ui/kit";
import { Stagger, StaggerItem } from "@/components/ui/motion";
import { getCurrentMerchant } from "@/lib/auth";
import { type BillItem, rupees } from "@/lib/counter-bill";
import { createClient } from "@/lib/supabase/server";
import { AutoRefresh } from "./auto-refresh";
import { DemoControls, OpenControls } from "./shop-controls";

export default function ShopAdminPage() {
  return (
    <main className="mx-auto flex w-full max-w-[1100px] flex-1 flex-col gap-4 px-4 py-4 sm:px-6">
      <Suspense fallback={<Loading>Opening your online store…</Loading>}>
        <ShopAdmin />
      </Suspense>
    </main>
  );
}

type OrderRow = {
  id: string;
  status: "open" | "paid" | "cancelled";
  method: "upi" | "cash";
  items: BillItem[];
  total_paise: number | string;
  buyer_name: string;
  created_at: string;
};

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", day: "numeric", month: "short" });

/** The owner's view of their online store: open it, share it, and watch orders take stock out. */
async function ShopAdmin() {
  await connection();
  const merchant = await getCurrentMerchant();
  const supabase = await createClient();
  const [{ data: shop }, { data: orders }, { data: products }, h] = await Promise.all([
    supabase.from("merchants").select("shop_slug, shop_open").eq("id", merchant.id).single(),
    supabase
      .from("counter_sales")
      .select("id, status, method, items, total_paise, buyer_name, created_at")
      .eq("channel", "online")
      .order("created_at", { ascending: false })
      .limit(25),
    supabase.from("products").select("id, name, unit, stock_qty, reorder_level, price_paise").order("name"),
    headers(),
  ]);

  // PUBLIC_APP_URL may be set but empty (locally): then the address this page was opened on.
  const origin = process.env.PUBLIC_APP_URL?.replace(/\/$/, "") || `${h.get("x-forwarded-proto") ?? "http"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
  const open = Boolean(shop?.shop_open);
  const url = shop?.shop_slug ? `${origin}/shop/${shop.shop_slug}` : null;
  const qr = open && url ? await QRCode.toDataURL(url, { margin: 1, width: 360, errorCorrectionLevel: "M" }) : null;

  const shelf = ((products ?? []) as { id: string; name: string; unit: string; stock_qty: number | string; reorder_level: number | string | null; price_paise: number | null }[])
    .map((p) => {
      const alertAt = Number(p.reorder_level ?? defaultAlertLevel(p.unit));
      const stock = Number(p.stock_qty);
      return { ...p, stock, alertAt, low: stock <= alertAt, ratio: alertAt > 0 ? stock / alertAt : stock };
    })
    .sort((a, b) => a.ratio - b.ratio);
  const unpriced = shelf.filter((p) => !p.price_paise).length;
  const paidToday = ((orders ?? []) as OrderRow[]).filter((o) => o.status === "paid" && new Date(o.created_at).toDateString() === new Date().toDateString());

  return (
    <>
      <AutoRefresh every={5000} />
      <PageHeader
        eyebrow="Online store"
        title={merchant.shopName}
        description="Customers order from their phones. Each order takes its goods out of stock, like a bill at your counter, and you get it on Telegram."
        actions={
          <Badge tone={open ? "success" : "neutral"} dot className={`px-3 py-1 text-sm ${open ? "[&>span:first-child]:animate-pulse" : ""}`}>
            {open ? "Open: taking orders" : "Closed"}
          </Badge>
        }
      />

      <section className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto]">
        <Card className="flex flex-col gap-3 p-5">
          <p className="max-w-[60ch] text-lg leading-snug">
            {open ? "Your store is open. Share the link, or put the QR code by the door." : "Your store is closed. Open it, and customers can order from their phones."}
          </p>
          {url && open && <p className="rounded-lg bg-paper px-3.5 py-2.5 font-medium break-all">{url.replace(/^https?:\/\//, "")}</p>}
          <OpenControls open={open} url={url} />
          {unpriced > 0 && (
            <p className="rounded-lg bg-warn-soft px-3.5 py-2.5 text-[15px] text-warn">
              {unpriced} product{unpriced === 1 ? " has" : "s have"} no price, so {unpriced === 1 ? "it isn't" : "they aren't"} in the store. Add prices on the{" "}
              <Link href="/dashboard/counter" className="font-medium underline">
                counter
              </Link>
              .
            </p>
          )}
        </Card>
        {qr && (
          <div className="bahi-cloth-flat flex items-center gap-5 rounded-2xl p-5 text-white max-md:justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element -- a data URL made on the server */}
            <img src={qr} alt="QR code of the store's link" width={148} height={148} className="rounded-lg bg-white p-1.5" />
            <p className="max-w-36 font-display text-2xl leading-tight font-bold">Scan to order from home</p>
          </div>
        )}
      </section>

      <section className="grid items-start gap-4 md:grid-cols-2">
        <Card>
          <CardHeader
            icon={<ShoppingBag />}
            title="Orders"
            description={`${paidToday.length} paid today, ${rupees(paidToday.reduce((sum, o) => sum + Number(o.total_paise), 0))}`}
          />
          {(orders ?? []).length === 0 ? (
            <div className="px-5 pb-5">
              <EmptyState icon={<ShoppingBag />} title="No online orders yet">
                Share the link or the QR code, and orders show up here as they come in.
              </EmptyState>
            </div>
          ) : (
            <Stagger as="ul" className="max-h-[28rem] divide-y divide-line overflow-y-auto border-t border-line">
              {((orders ?? []) as OrderRow[]).map((o) => (
                <StaggerItem as="li" key={o.id} className="flex items-start justify-between gap-3 px-5 py-3 text-[15px] transition-colors hover:bg-accent-soft/30">
                  <span className="min-w-0">
                    <span className="font-medium">{o.buyer_name}</span> <span className="text-muted">{when(o.created_at)}</span>
                    <span className="block truncate text-muted">{o.items.map((i) => `${i.name} × ${Number(i.quantity.toFixed(3))}`).join(", ")}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <span className="font-semibold tabular-nums">{rupees(Number(o.total_paise))}</span>
                    <Badge tone={o.status === "paid" ? "success" : o.status === "open" ? "warn" : "danger"}>
                      {o.status === "paid" ? (o.method === "upi" ? "Paid by UPI" : "Cash on delivery") : o.status === "open" ? "Waiting for UPI" : "Cancelled"}
                    </Badge>
                  </span>
                </StaggerItem>
              ))}
            </Stagger>
          )}
        </Card>

        <Card>
          <CardHeader icon={<Boxes />} title="Stock now" description={`${shelf.filter((p) => p.low).length} at alert level, lowest first`} />
          <ul className="max-h-[28rem] divide-y divide-line overflow-y-auto border-t border-line">
            {shelf.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-5 py-2 text-[15px]">
                <GoodsPicture name={p.name} size={32} className="shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{p.name}</span>
                  <span className="mt-1 block h-1 overflow-hidden rounded-full bg-line/70">
                    <span
                      className={`block h-full rounded-full ${p.low ? "bg-danger" : p.ratio < 2 ? "bg-warn" : "bg-success"}`}
                      style={{ width: `${Math.min(100, Math.max(4, (p.ratio / 4) * 100))}%` }}
                    />
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end tabular-nums">
                  <span className={p.low ? "font-semibold text-danger" : "font-medium"}>
                    {Number(p.stock.toFixed(3))} {p.unit}
                  </span>
                  <span className="text-xs text-muted">alert at {Number(p.alertAt.toFixed(3))}</span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </section>

      <details className="rounded-2xl bg-surface px-5 py-3.5">
        <summary className="cursor-pointer font-medium">Set up a demo</summary>
        <p className="mt-1 mb-4 max-w-[75ch] text-[15px] leading-snug text-muted">
          Fill the store with a small supermarket&apos;s everyday range (stock starts a little above each alert level, so a few orders take items low), and refill whatever ran low
          to run the demo again. Both are recorded as stock coming in.
        </p>
        <DemoControls />
      </details>
    </>
  );
}

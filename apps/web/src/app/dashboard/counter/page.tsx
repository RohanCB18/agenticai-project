import { connection } from "next/server";
import { Suspense } from "react";
import { defaultAlertLevel } from "@munshi/agents";
import { Loading, PageHeader } from "@/components/ui/kit";
import { getCurrentMerchant } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Till, type TillCustomer, type TillProduct } from "./till";

export default function CounterPage() {
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-8 sm:px-8">
      <Suspense fallback={<Loading>Opening the counter…</Loading>}>
        <Counter />
      </Suspense>
    </main>
  );
}

/** The till: bill what the customer buys, take the payment, and the stock goes down by itself. */
async function Counter() {
  await connection();
  const merchant = await getCurrentMerchant();
  const supabase = await createClient();
  const [{ data: products }, { data: customers }] = await Promise.all([
    supabase.from("products").select("id, name, aliases, unit, stock_qty, reorder_level, price_paise, barcode").order("name"),
    supabase.from("customers").select("id, name").order("name"),
  ]);

  const tillProducts: TillProduct[] = (products ?? []).map((p) => ({
    id: p.id as string,
    name: p.name as string,
    aliases: (p.aliases as string[]) ?? [],
    unit: p.unit as string,
    stock: Number(p.stock_qty),
    alertAt: Number(p.reorder_level ?? defaultAlertLevel(p.unit as string)),
    pricePaise: p.price_paise === null ? null : Number(p.price_paise),
    barcode: (p.barcode as string | null) ?? null,
  }));
  const tillCustomers: TillCustomer[] = (customers ?? []).map((c) => ({ id: c.id as string, name: c.name as string }));

  return (
    <>
      <PageHeader eyebrow="Counter" title={merchant.shopName} description="Scan or search, take the payment, and stock goes down by itself." />
      <Till shopName={merchant.shopName} products={tillProducts} customers={tillCustomers} />
    </>
  );
}

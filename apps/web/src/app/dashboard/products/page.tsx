import { connection } from "next/server";
import { Suspense } from "react";
import { defaultAlertLevel } from "@munshi/agents";
import { AskButton } from "@/app/dashboard/ask-button";
import { Loading, PageHeader, button } from "@/components/ui/kit";
import { getCurrentMerchant } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ProductList, type ProductRow } from "./product-list";

export default function ProductsPage() {
  return (
    <main className="mx-auto flex w-full max-w-[1100px] flex-1 flex-col gap-4 px-4 py-4 sm:px-6">
      <Suspense fallback={<Loading>Opening your products…</Loading>}>
        <Products />
      </Suspense>
    </main>
  );
}

/** Stock, price, HSN code and GST rate. The tags come from approved bills, or by asking Munshi. */
async function Products() {
  await connection();
  const merchant = await getCurrentMerchant();
  const supabase = await createClient();
  const { data } = await supabase.from("products").select("id, name, aliases, unit, stock_qty, reorder_level, price_paise, hsn, gst_rate, gst_citation").order("name");
  const products: ProductRow[] = (data ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    aliases: p.aliases ?? [],
    unit: p.unit,
    stock: Number(p.stock_qty),
    alertAt: Number(p.reorder_level ?? defaultAlertLevel(p.unit)),
    pricePaise: p.price_paise === null ? null : Number(p.price_paise),
    hsn: p.hsn,
    gstRate: p.gst_rate === null ? null : Number(p.gst_rate),
    citation: p.gst_citation,
  }));
  const untagged = products.filter((p) => !p.hsn || p.gstRate === null).length;

  return (
    <>
      <PageHeader
        eyebrow="Products"
        title={merchant.shopName}
        description="GST rates are copied from the official notification, never typed in. Hover a rate to see which one."
        actions={
          untagged > 0 && (
            <AskButton ask="Baaki sab products ka HSN laga do" className={button()}>
              Tag {untagged === 1 ? "the last one" : `all ${untagged}`}
            </AskButton>
          )
        }
      />
      <ProductList products={products} />
    </>
  );
}

import { connection } from "next/server";
import { Suspense } from "react";
import { FileCheck2, Package } from "lucide-react";
import { Badge, Card, CardHeader, EmptyState, Loading, PageHeader } from "@/components/ui/kit";
import { NumberTicker, Stagger, StaggerItem } from "@/components/ui/motion";
import { getCurrentMerchant } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export default function ProductsPage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-4 py-8 sm:px-8 sm:py-10">
      <Suspense fallback={<Loading>Opening your products…</Loading>}>
        <Products />
      </Suspense>
    </main>
  );
}

/** Each product's HSN code and GST rate: set from approved bills, or by asking Munshi. Read-only here. */
async function Products() {
  await connection();
  const merchant = await getCurrentMerchant();
  const supabase = await createClient();
  const { data: products } = await supabase.from("products").select("id, name, unit, stock_qty, hsn, gst_rate, gst_citation").order("name");
  const rows = products ?? [];
  const tagged = rows.filter((p) => p.hsn && p.gst_rate !== null).length;
  const share = rows.length ? Math.round((tagged / rows.length) * 100) : 0;

  return (
    <>
      <PageHeader
        eyebrow="Products and GST"
        title={merchant.shopName}
        description={
          <>
            Tags come from supplier bills you approve, or ask Munshi: &ldquo;Maggi ka HSN laga do&rdquo;. Every rate is copied from the official notification shown, never typed in.
          </>
        }
      />

      <Card className="animate-rise p-5 [animation-delay:80ms]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-success-soft text-success">
              <FileCheck2 className="size-5" />
            </span>
            <div>
              <p className="font-display text-2xl font-semibold tabular-nums">
                <NumberTicker value={tagged} /> <span className="text-base font-normal text-muted">of {rows.length} tagged</span>
              </p>
              <p className="text-sm text-muted">HSN codes and GST rates</p>
            </div>
          </div>
          <p className="font-display text-3xl font-semibold text-success tabular-nums">
            <NumberTicker value={share} />%
          </p>
        </div>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-line/70">
          <div className="h-full origin-left animate-grow rounded-full bg-success [animation-delay:250ms]" style={{ width: `${share}%` }} />
        </div>
      </Card>

      <Card className="animate-rise [animation-delay:160ms]">
        <CardHeader icon={<Package />} title="Your products" description="Stock, HSN code and GST rate" />
        {rows.length > 0 ? (
          <Stagger as="ul" className="divide-y divide-line border-t border-line">
            {rows.map((p) => (
              <StaggerItem as="li" key={p.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-3.5 transition-colors hover:bg-accent-soft/30">
                <div className="min-w-0">
                  <p className="font-medium">{p.name}</p>
                  <p className="text-sm text-muted">
                    {Number(p.stock_qty)} {p.unit} in stock
                    {p.gst_citation ? ` · ${p.gst_citation}` : ""}
                  </p>
                </div>
                {p.hsn ? (
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="rounded-lg bg-paper px-2 py-1 font-mono text-xs ring-1 ring-line">HSN {p.hsn}</span>
                    {p.gst_rate === null ? <Badge tone="warn">Rate to choose</Badge> : <Badge tone="success">{Number(p.gst_rate)}% GST</Badge>}
                  </span>
                ) : (
                  <Badge>Not tagged</Badge>
                )}
              </StaggerItem>
            ))}
          </Stagger>
        ) : (
          <div className="px-5 pb-5">
            <EmptyState icon={<Package />} title="No products yet">
              Tell Munshi &ldquo;Maggi naya product hai, 20 packet aaye&rdquo;, or send a photo of a supplier bill on Telegram.
            </EmptyState>
          </div>
        )}
      </Card>
    </>
  );
}

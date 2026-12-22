"use client";

import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { ArrowDown, Search } from "lucide-react";
import { AskButton } from "@/app/dashboard/ask-button";
import { GoodsPicture } from "@/components/ui/goods-picture";
import { button, field } from "@/components/ui/kit";
import { rupees } from "@/lib/counter-bill";
import { cn } from "@/lib/utils";

export type ProductRow = {
  id: string;
  name: string;
  aliases: string[];
  unit: string;
  stock: number;
  alertAt: number;
  pricePaise: number | null;
  hsn: string | null;
  gstRate: number | null;
  citation: string | null;
};

type Show = "all" | "low" | "untagged";
type Sort = "name" | "stock" | "price" | "gst";

const amount = (n: number) => Number(n.toFixed(3));
const fill = (p: ProductRow) => (p.alertAt > 0 ? p.stock / (p.alertAt * 3) : 1);
const low = (p: ProductRow) => p.stock <= p.alertAt;
const tagged = (p: ProductRow) => p.hsn !== null && p.gstRate !== null;

const COLUMNS: { id: Sort; label: string; className: string }[] = [
  { id: "name", label: "Product", className: "pl-[4.25rem] text-left" },
  { id: "stock", label: "Stock", className: "text-left max-sm:hidden" },
  { id: "price", label: "Price", className: "text-right" },
  { id: "gst", label: "GST", className: "text-right" },
];
const GRID = "grid grid-cols-[minmax(0,1fr)_5rem_7rem] items-center gap-x-4 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_5rem_9rem]";

/** Every product, to search, narrow and sort. Rows glide to their new places when the order changes. */
export function ProductList({ products }: { products: ProductRow[] }) {
  const [query, setQuery] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [sort, setSort] = useState<{ by: Sort; down: boolean }>({ by: "name", down: false });

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const value = (p: ProductRow) => (sort.by === "stock" ? fill(p) : sort.by === "price" ? (p.pricePaise ?? -1) : (p.gstRate ?? -1));
    return products
      .filter((p) => (show === "low" ? low(p) : show === "untagged" ? !tagged(p) : true))
      .filter((p) => !q || [p.name, ...p.aliases, p.hsn ?? ""].some((t) => t.toLowerCase().includes(q)))
      .sort((a, b) => (sort.by === "name" ? a.name.localeCompare(b.name) : value(a) - value(b)) * (sort.down ? -1 : 1));
  }, [products, query, show, sort]);

  const tabs: { id: Show; label: string; count: number }[] = [
    { id: "all", label: "All", count: products.length },
    { id: "low", label: "Running low", count: products.filter(low).length },
    { id: "untagged", label: "No GST tag", count: products.filter((p) => !tagged(p)).length },
  ];

  return (
    <section className="overflow-hidden rounded-2xl bg-surface" aria-label="Your products">
      <div className="flex flex-wrap items-center gap-2 p-3">
        <div className="flex rounded-lg bg-paper p-0.5" role="group" aria-label="Show">
          {tabs.map((t) => (
            <button key={t.id} type="button" aria-pressed={show === t.id} onClick={() => setShow(t.id)} className="relative rounded-md px-3 py-1.5 text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-accent">
              {show === t.id && <motion.span layoutId="products-show" className="absolute inset-0 rounded-md bg-surface shadow-sm" transition={{ type: "spring", stiffness: 500, damping: 40 }} />}
              <span className={cn("relative", show === t.id ? "font-medium" : "text-muted")}>
                {t.label} <span className="tabular-nums">{t.count}</span>
              </span>
            </button>
          ))}
        </div>
        <label className="relative ml-auto w-full sm:w-64">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} className={cn(field, "h-10 border-transparent bg-paper py-0 pl-9")} placeholder="Name or HSN code" aria-label="Search products" />
        </label>
      </div>

      <div className={cn(GRID, "border-y border-line px-3 text-sm text-muted")}>
        {COLUMNS.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setSort((s) => ({ by: c.id, down: s.by === c.id ? !s.down : false }))}
            aria-label={`Sort by ${c.label}`}
            className={cn("group h-9 outline-none hover:text-ink focus-visible:text-accent", c.className, sort.by === c.id && "font-medium text-ink")}
          >
            {c.label}
            <ArrowDown className={cn("ml-1 inline size-3.5 transition-[rotate,opacity]", sort.by === c.id ? "opacity-100" : "opacity-0 group-hover:opacity-50", !sort.down && "rotate-180")} />
          </button>
        ))}
      </div>

      <ul className="ledger-margin [--margin-at:4.25rem]">
        <AnimatePresence initial={false} mode="popLayout">
          {rows.map((p) => (
            <motion.li
              key={p.id}
              layout="position"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.1 } }}
              transition={{ type: "spring", stiffness: 420, damping: 40 }}
              className={cn(GRID, "min-h-15 border-b border-line/80 px-3 py-1.5 last:border-0")}
            >
              <span className="flex min-w-0 items-center gap-5">
                <GoodsPicture name={p.name} aliases={p.aliases} size={40} className="shrink-0" />
                <span className="min-w-0">
                  <span className="block truncate font-medium">{p.name}</span>
                  <span className={cn("text-sm sm:hidden", low(p) ? "font-medium text-danger" : "text-muted")}>
                    {amount(p.stock)} {p.unit}
                  </span>
                </span>
              </span>
              <span className="max-sm:hidden">
                <span className={cn("text-[15px]", low(p) && "font-semibold text-danger")}>
                  {amount(p.stock)} {p.unit}
                </span>
                <span className="mt-1 block h-1.5 max-w-36 overflow-hidden rounded-full bg-paper">
                  <span className={cn("block h-full rounded-full", low(p) ? "bg-danger" : "bg-success")} style={{ width: `${Math.min(100, Math.max(4, fill(p) * 100))}%` }} />
                </span>
              </span>
              <span className="text-right font-semibold tabular-nums">{p.pricePaise ? rupees(p.pricePaise) : <span className="font-normal text-muted">None</span>}</span>
              <span className="text-right">
                {tagged(p) ? (
                  <span title={p.citation ?? undefined}>
                    <span className="block font-semibold">{p.gstRate}%</span>
                    <span className="text-sm text-muted tabular-nums">HSN {p.hsn}</span>
                  </span>
                ) : (
                  <AskButton ask={`${p.name} ka HSN laga do`} label={`Ask Munshi for the GST tag of ${p.name}`} className={button({ variant: "secondary", size: "sm" })}>
                    Find tag
                  </AskButton>
                )}
              </span>
            </motion.li>
          ))}
        </AnimatePresence>
        {rows.length === 0 && <li className="py-10 pr-6 pl-[5.25rem] text-muted">{products.length ? "Nothing here matches." : "No products yet. Tell Munshi “Maggi naya product hai, 20 packet aaye”, or send a photo of a supplier bill on Telegram."}</li>}
      </ul>
    </section>
  );
}

import { defaultAlertLevel } from "@munshi/agents";
import { apiRoute, preflight, rows } from "@/lib/api-v1";

type Row = { id: string; name: string; unit: string; stock_qty: number | string; reorder_level: number | string | null; price_paise: number | null; hsn: string | null; gst_rate: number | string | null };

/** GET /api/v1/products: products with stock, price and GST. ?low=1 lists only those at or below their alert level. */
export const GET = apiRoute(async ({ caller, db, url }) => {
  const data = rows(
    await db
      .from("products")
      .select("id, name, unit, stock_qty, reorder_level, price_paise, hsn, gst_rate")
      .eq("merchant_id", caller.merchantId)
      .order("name"),
  ) as Row[];

  const products = data.map((r) => ({
    id: r.id,
    name: r.name,
    unit: r.unit,
    stock: Number(r.stock_qty),
    // Munshi's default for the unit when the owner never set one, as in the app.
    alertLevel: r.reorder_level === null ? defaultAlertLevel(r.unit) : Number(r.reorder_level),
    pricePaise: r.price_paise,
    hsn: r.hsn,
    gstRate: r.gst_rate === null ? null : Number(r.gst_rate),
  }));
  const low = url.searchParams.get("low") === "1";
  return { products: low ? products.filter((p) => p.stock <= p.alertLevel) : products };
});

export const OPTIONS = preflight;

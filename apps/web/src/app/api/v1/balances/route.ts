import { apiRoute, preflight, rows } from "@/lib/api-v1";

type Row = { customer_id: string; name: string; outstanding_paise: number | string; last_credit_at: string | null; last_payment_at: string | null };

/** GET /api/v1/balances: who owes the shop money. ?all=1 includes customers who owe nothing. */
export const GET = apiRoute(async ({ caller, db, url }) => {
  let query = db
    .from("customer_balances")
    .select("customer_id, name, outstanding_paise, last_credit_at, last_payment_at")
    .eq("merchant_id", caller.merchantId)
    .order("outstanding_paise", { ascending: false });
  if (url.searchParams.get("all") !== "1") query = query.gt("outstanding_paise", 0);
  const data = rows(await query) as Row[];

  const customers = data.map((r) => ({
    id: r.customer_id,
    name: r.name,
    owesPaise: Number(r.outstanding_paise),
    lastCreditAt: r.last_credit_at,
    lastPaymentAt: r.last_payment_at,
  }));
  return { totalOwedPaise: customers.reduce((sum, c) => sum + Math.max(c.owesPaise, 0), 0), customers };
});

export const OPTIONS = preflight;

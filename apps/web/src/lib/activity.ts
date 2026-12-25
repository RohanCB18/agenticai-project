// Turns rows of the audit log into plain sentences for the dashboard's "What Munshi did" feed.

export type AuditRow = {
  id: string | number;
  actor: string;
  action: string;
  details: Record<string, unknown> | null;
  created_at: string;
};

export type ActivityIcon = "bill" | "cart" | "money" | "link" | "truck" | "box" | "person" | "receipt" | "search" | "bank" | "edit" | "spark";

export type Activity = {
  id: string;
  at: string;
  actor: string;
  title: string;
  meta?: string;
  detail?: string;
  icon: ActivityIcon;
  tone: "neutral" | "success" | "danger";
};

const ACTORS: Record<string, string> = {
  owner: "You",
  customer: "A customer",
  cashfree: "Cashfree",
  deliveries: "Your wholesaler",
  "browser-agent": "Munshi",
  "khata-agent": "Munshi",
};

const rupees = (paise: unknown) => {
  const n = Number(paise);
  if (!Number.isFinite(n)) return "";
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: n % 100 ? 2 : 0 }).format(n / 100);
};

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const count = (v: unknown) => (Array.isArray(v) ? v.length : Number(v) || 0);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One audit row as a sentence: "You billed ₹450 at the counter". Unknown actions still read sensibly. */
export function describeActivity(row: AuditRow, customerName: (id: unknown) => string | undefined = () => undefined): Activity {
  const d = row.details ?? {};
  const who = customerName(d.customerId);
  const base = { id: String(row.id), at: row.created_at, actor: ACTORS[row.actor] ?? "Munshi", tone: "neutral" as const };
  const say = (title: string, icon: ActivityIcon, extra: Partial<Activity> = {}): Activity => ({ ...base, title, icon, ...extra });

  switch (row.action) {
    case "counter_bill":
      return say(`billed a customer at the counter`, "bill", { meta: text(d.summary), detail: d.method ? `Paid by ${String(d.method).toUpperCase()}` : undefined });
    case "online_order":
      return say(`ordered ${rupees(d.totalPaise)} from your online shop`, "cart", { meta: `${plural(count(d.items), "item")} · ${d.method === "cash" ? "cash on delivery" : "paid online"}` });
    case "payment_link_sent":
      return say(`sent a payment link for ${rupees(d.amountPaise)}`, "link", { meta: who ? `to ${who}` : undefined });
    case "payment_qr_shown":
      return say(`showed a UPI QR for ${rupees(d.amountPaise)}`, "link", { meta: who ? `for ${who}` : undefined });
    case "payment_link_paid":
    case "payment_qr_paid":
      return say(`confirmed ${rupees(d.newlyPaid)} received`, "money", { tone: "success", meta: row.action === "payment_link_paid" ? "Payment link" : "UPI QR" });
    case "supplier_payout": {
      const failed = /fail|reject|cancel/i.test(String(d.status ?? ""));
      return say(failed ? `couldn't pay a supplier ${rupees(d.amountPaise)}` : `paid a supplier ${rupees(d.amountPaise)}`, "bank", {
        tone: failed ? "danger" : "success",
        meta: text(d.status) ? `Status: ${String(d.status).toLowerCase()}` : undefined,
      });
    }
    case "supplier_payment_recorded":
      return say(`noted ${rupees(d.amountPaise)} you gave a supplier`, "money", { meta: [text(d.supplier) ? `to ${d.supplier}` : undefined, text(d.paidBy)].filter(Boolean).join(", ") || undefined });
    case "supplier_order_placed":
      return say(`ordered ${rupees(d.totalPaise)} of stock`, "truck", { meta: text(d.supplier) ? `from ${d.supplier}` : undefined, detail: text(d.orderId) ? `Order ${d.orderId}` : undefined });
    case "restock_advice": {
      const reasons = [...(Array.isArray(d.order) ? d.order : []), ...(Array.isArray(d.left) ? d.left : [])].filter((r): r is string => typeof r === "string");
      const looked = Array.isArray(d.looked) ? d.looked.filter((l): l is string => typeof l === "string" && l !== "quote") : [];
      return say(d.decision === "order" ? `worked out a restock of ${rupees(d.totalPaise)}` : "looked into low stock and chose to wait", "spark", {
        meta: looked.length ? `Checked ${looked.join(", ")}` : undefined,
        detail: reasons.join(" · ") || undefined,
      });
    }
    case "restock_ordered":
      return say(`placed your approved restock of ${rupees(d.totalPaise)}`, "truck", { detail: text(d.orderId) ? `Order ${d.orderId}` : undefined });
    case "supplier_delivery": {
      const missing = count(d.unplaced);
      return say(`delivered ${plural(count(d.received), "item")}`, "truck", {
        tone: missing ? "danger" : "success",
        meta: missing ? `${plural(missing, "line")} couldn't be matched to your stock` : "All added to stock",
        detail: text(d.orderId) ? `Order ${d.orderId}${text(d.invoiceNo) ? ` · invoice ${d.invoiceNo}` : ""}` : undefined,
      });
    }
    case "product_added":
      return say(`added ${text(d.name) ?? "a product"} to your stock`, "box", { meta: text(d.unit) ? `sold by the ${d.unit}` : undefined });
    case "product_gst_tagged":
      return say(`tagged a product with its GST rate`, "receipt", { meta: d.gstRate !== undefined ? `${d.gstRate}% GST${text(d.hsn) ? ` · HSN ${d.hsn}` : ""}` : undefined, detail: text(d.citation) });
    case "customer_added":
      return say(`added ${text(d.name) ?? "a customer"} to your khata`, "person");
    case "customer_updated":
      return say(`updated ${who ?? "a customer"}'s details`, "person");
    case "ledger_entry_corrected":
      return say(`corrected an entry${who ? ` for ${who}` : ""}`, "edit", { meta: d.was !== undefined ? `was ${rupees(d.was)}` : undefined });
    case "gst_portal_lookup":
      return say(`checked the GST portal`, "search", { meta: text(d.question), detail: text(d.answer) ?? text(d.summary) });
    case "supplier_payout_account_added":
      return say(`added a supplier's ${d.method === "upi" ? "UPI ID" : "bank account"} for payouts`, "bank");
    case "supplier_payouts_stopped":
      return say(`stopped payouts to a supplier`, "bank");
    case "sample_products":
      return say(`added ${plural(count(d.added), "sample product")}`, "spark");
    case "demo_refill":
      return say(`refilled ${plural(count(d.refilled), "demo product")}`, "spark");
    default:
      return say(row.action.replaceAll("_", " "), "spark");
  }
}

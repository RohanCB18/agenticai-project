import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseKhataStore } from "./khata-store";
import { closeSupplierPages } from "./supplier-payouts";

vi.mock("./supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("./supplier-payouts", async (original) => ({ ...(await original<typeof import("./supplier-payouts")>()), closeSupplierPages: vi.fn(async () => []) }));

// Money the owner gave a supplier themselves, through the real store: which rows it writes and which
// it counts. Cashfree's own payments are in two tables, and must be counted from one of them only.

type Row = Record<string, unknown>;

/** Just enough of the Supabase query builder: filters, order, limit and insert over in-memory rows. */
function fakeDb(tables: Record<string, Row[]>) {
  let seq = 0;
  const from = (table: string) => {
    let rows = [...(tables[table] ??= [])];
    const q = {
      select: () => q,
      eq: (key: string, value: unknown) => ((rows = rows.filter((r) => r[key] === value)), q),
      neq: (key: string, value: unknown) => ((rows = rows.filter((r) => r[key] !== value)), q),
      in: (key: string, values: unknown[]) => ((rows = rows.filter((r) => values.includes(r[key]))), q),
      ilike: (key: string, value: string) => ((rows = rows.filter((r) => String(r[key]).toLowerCase() === value.toLowerCase())), q),
      order: (key: string, { ascending }: { ascending: boolean }) => (rows.sort((a, b) => String(a[key]).localeCompare(String(b[key])) * (ascending ? 1 : -1)), q),
      limit: (n: number) => ((rows = rows.slice(0, n)), q),
      insert: (row: Row) => {
        const saved = { id: `new_${++seq}`, created_at: new Date().toISOString(), ...row };
        tables[table]!.push(saved);
        rows = [saved];
        return q;
      },
      single: async () => ({ data: rows[0] ?? null, error: null }),
      then: (resolve: (result: { data: Row[]; error: null }) => void) => resolve({ data: rows, error: null }),
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

const shop = { merchant_id: "m1" };
let tables: Record<string, Row[]>;
const store = () => createSupabaseKhataStore(fakeDb(tables), "m1", { source: "telegram" });

beforeEach(() => {
  vi.clearAllMocks();
  tables = {
    suppliers: [{ ...shop, id: "sup_1", name: "SHARMA TRADERS" }],
    supplier_orders: [
      { ...shop, id: "o1", supplier: "Sharma Traders", order_ref: "ST-1", total_paise: 420000, created_at: "2026-12-20T09:00:00Z", status: "delivered", lines: [] },
      { ...shop, id: "o2", supplier: "Sharma Traders", order_ref: "ST-2", total_paise: 150000, created_at: "2026-12-21T09:00:00Z", status: "confirmed", lines: [] },
    ],
    // One payment through Cashfree: a payout, and the khata entry its webhook wrote.
    supplier_payouts: [{ ...shop, id: "p1", supplier_id: "sup_1", supplier_order_id: "o2", amount_paise: 150000, status: "success", payment_url: null, utr: "U1", created_at: "2026-12-21T10:00:00Z" }],
    ledger_entries: [{ ...shop, id: "l1", supplier_id: "sup_1", kind: "supplier_payment", amount_paise: 150000, note: "Paid SHARMA TRADERS · UTR U1", source: "webhook", created_at: "2026-12-21T10:00:05Z" }],
  };
});

const owed = async () => (await store().supplierAccount("Sharma Traders")).due.map((o) => [o.orderRef, o.totalPaise]);

describe("money the owner gave a supplier", () => {
  it("goes in the khata, not among Cashfree's payments, and comes off what is owed", async () => {
    expect(await owed()).toEqual([["ST-1", 420000]]); // the Cashfree payment counted once
    const { entry, closedPages } = await store().recordSupplierPayment({ supplier: { id: "sup_1", name: "SHARMA TRADERS" }, amountPaise: 50000, paidBy: "cash" });
    expect(entry).toMatchObject({ kind: "supplier_payment", supplierId: "sup_1", amountPaise: 50000, note: "cash", source: "telegram" });
    expect(closedPages).toEqual([]);
    expect(tables.supplier_payouts).toHaveLength(1);
    expect(await owed()).toEqual([["ST-1", 370000]]);
    expect(await store().recentSupplierPayouts!("sup_1")).toEqual([
      expect.objectContaining({ amountPaise: 50000, paidBy: "in cash" }),
      { amountPaise: 150000, status: "success", utr: "U1", at: "2026-12-21T10:00:00Z" },
    ]);
  });

  it("closes the page it makes wrong, and is still saved when Cashfree can't be reached", async () => {
    tables.supplier_payouts!.push({ ...shop, id: "p2", supplier_id: "sup_1", supplier_order_id: "o1", amount_paise: 420000, status: "pending", payment_url: "https://x", utr: null, created_at: "2026-12-22T10:00:00Z" });
    vi.mocked(closeSupplierPages).mockRejectedValueOnce(new Error("fetch failed"));
    const { closedPages } = await store().recordSupplierPayment({ supplier: { id: "sup_1", name: "SHARMA TRADERS" }, amountPaise: 420000, paidBy: "cash" });
    expect(closeSupplierPages).toHaveBeenCalledWith({}, "m1", "sup_1", [420000]);
    expect(closedPages).toEqual([]);
    // The page is still open at Cashfree, but it isn't owed any more.
    expect(await store().supplierAccount("Sharma Traders")).toEqual({ due: [], pages: [] });
  });

  it("adds a supplier known only from its orders by name, with nowhere to pay", async () => {
    tables.suppliers = [];
    tables.supplier_payouts = [];
    await store().recordSupplierPayment({ supplier: { id: null, name: "Sharma Traders" }, amountPaise: 50000, paidBy: "upi" });
    expect(tables.suppliers).toEqual([expect.objectContaining({ merchant_id: "m1", name: "Sharma Traders" })]);
    expect(tables.suppliers[0]).not.toHaveProperty("payout_vpa");
    expect(await owed()).toEqual([
      ["ST-2", 150000],
      ["ST-1", 370000],
    ]);
  });
});

import type { ModelMessage } from "ai";
import { MemoryStore } from "../src/testing/memory-store";

/** The owner's real account with Sharma Traders on 23 Dec 2026: ₹26,528.80 owed, ₹1,462 of it on a payment page. */
export async function duesShop() {
  const store = new MemoryStore();
  const rohan = await store.addCustomer({ name: "Rohan" });
  await store.addCustomer({ name: "Fatima" });
  await store.addLedgerEntry({ kind: "credit_given", amountPaise: 39000, customerId: rohan.id });
  store.suppliers = [
    { id: "sup_1", name: "SHARMA TRADERS", aliases: [], account: "UPI su•••@upi", verified: true },
    { id: "sup_2", name: "Gupta Wholesale", aliases: [], account: null, verified: false },
  ];
  const orders: [id: string, rupees: number, day: string, item: string, quantity: number, paid: boolean][] = [
    ["ST-060AE84C", 7114.8, "2026-12-22", "Besan", 60, false],
    ["ST-3D53B5DF", 17472, "2026-12-23", "Rice", 350, false],
    ["ST-6C440033", 1780, "2026-12-23", "Moong Dal", 15, false],
    ["ST-E41CCDF0", 1500, "2026-12-23", "Colgate Toothpaste", 20, false],
    ["ST-57AF6AA4", 1462, "2026-12-23", "Rava", 30, false],
    ["ST-375E7213", 1760, "2026-12-23", "Rava", 40, true],
  ];
  for (const [i, [orderId, rupees, day, item, quantity, paid]] of orders.entries()) {
    const totalPaise = Math.round(rupees * 100);
    const total = `₹${rupees.toLocaleString("en-IN")}`;
    store.supplierOrders.push({ supplier: "Sharma Traders", orderId, quoteId: `q${i}`, lines: [{ item, quantity, unit: item === "Colgate Toothpaste" ? "piece" : "kg", amount: total } as never], total, totalPaise, deliverySlot: "Today", payment: "Pay on delivery" });
    store.supplierOrderTimes.set(orderId, { orderedAt: `${day}T0${i + 1}:00:00Z`, deliveredAt: `${day}T0${i + 1}:30:00Z` });
    if (paid) store.payouts.push({ id: `p${i}`, supplierId: "sup_1", supplierOrderId: orderId, status: "success", amountPaise: totalPaise, utr: "1798027480030870", reason: null, at: `${day}T07:00:00Z` });
  }
  store.payouts.unshift(
    { id: "loose", supplierId: "sup_1", status: "success", amountPaise: 280000, utr: "1798021498000001", reason: null, at: "2026-12-23T10:24:00Z" },
    { id: "page", supplierId: "sup_1", supplierOrderId: "ST-57AF6AA4", status: "pending", amountPaise: 146200, utr: null, reason: null, paymentUrl: "https://payments-test.cashfree.com/links/x", at: "2026-12-23T11:48:00Z" },
  );
  return store;
}

/** What was in the chat just before: Munshi's own restock messages. */
export const BEFORE: ModelMessage[] = [
  { role: "user", content: "Rava 25 kg bik gaya" },
  { role: "assistant", content: "Rava 25 kg bik gaya. Ab 8 kg bacha hai." },
  { role: "assistant", content: "✅ Order ST-375E7213 placed with Sharma Traders: ₹1,760, delivery today, about 3 minutes after you order (demo).\n\n💸 Paid ₹1,760 to Sharma Traders from your Cashfree balance (to UPI su•••@upi). UTR 1798027480030870." },
];

export type DuesCase = { ask: string; tool: "supplierDues" | "getBalances"; says: RegExp; not?: RegExp; then?: { answer: string; pays: number | null } };
/** Questions about what is owed, to a supplier and by customers, and what the reply must and mustn't say. */
export const DUES_CASES: DuesCase[] = [
  { ask: "sharma traders ko abhi total kitna dena hai", tool: "supplierDues", says: /26,?528/, not: /390|Rohan/, then: { answer: "haan", pays: 25066.8 } },
  { ask: "wholesaler ko kitna dena hai?", tool: "supplierDues", says: /26,?528/, not: /390|Rohan/ },
  { ask: "Sharma Traders ge eshtu kodbeku?", tool: "supplierDues", says: /26,?528/, not: /390|Rohan/ },
  { ask: "how much do I owe Sharma Traders?", tool: "supplierDues", says: /26,?528/, not: /390|Rohan/ },
  { ask: "Sharma Traders ko 100 rupaye payment kar do", tool: "supplierDues", says: /100/, then: { answer: "haan", pays: 100 } },
  { ask: "supplier ka kitna baaki hai abhi?", tool: "supplierDues", says: /26,?528/, not: /390|Rohan/ },
  { ask: "Rohan ka kitna baaki hai?", tool: "getBalances", says: /390/, not: /26,?528|Sharma/i },
  { ask: "sabka kitna udhaar baaki hai?", tool: "getBalances", says: /390/, not: /26,?528|Sharma/i },
];

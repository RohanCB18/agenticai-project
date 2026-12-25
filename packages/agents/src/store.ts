import type { Language, LedgerKind, Paise } from "@munshi/db";
import type { SupplierOrder } from "./supplier";
import type { PaidBy } from "./supplier-account";

// The khata agent talks to storage only through this interface, so it can run
// against Supabase in the app and an in-memory fake in tests.

export type Customer = { id: string; name: string; aliases: string[]; phone: string | null; language: Language | null };
export type Product = {
  id: string;
  name: string;
  aliases: string[];
  unit: string;
  stockQty: number;
  /** The stock level that triggers a restock ask: the owner's, or Munshi's default for the unit. */
  reorderLevel: number | null;
  /** True when reorderLevel is Munshi's default, not one the owner set. */
  alertIsDefault?: boolean;
  pricePaise: number | null;
  /** HSN code, digits only, and the official GST rate with the entry it comes from. Null until tagged. */
  hsn?: string | null;
  gstRate?: number | null;
  gstCitation?: string | null;
};
export type Balance = { customerId: string; name: string; outstandingPaise: Paise; lastCreditAt: string | null; lastPaymentAt: string | null };
export type LedgerEntry = {
  id: string;
  kind: LedgerKind;
  amountPaise: Paise;
  customerId: string | null;
  /** Who was paid, on a supplier_payment. */
  supplierId?: string | null;
  note: string | null;
  createdAt: string;
  /** Who wrote it: the owner (chat, voice, telegram, whatsapp, mcp), Cashfree (webhook) or Munshi itself (system). */
  source?: string;
};

export type PaymentLink = {
  id: string;
  url: string;
  amountPaise: Paise;
  status: string;
  expiresAt: string | null;
  /** True only if the customer was actually told (Cashfree sends SMS in production, not sandbox). */
  customerNotified: boolean;
};
export type PaymentQr = { id: string; amountPaise: Paise; expiresAt: string };
export type PaymentCheck = { paidPaise: Paise; stillOpen: number };
/** Something the owner asked Munshi to remember. customerId is null for a shop-wide fact. */
export type Memory = { id: string; fact: string; customerId: string | null; createdAt: string };

/**
 * A supplier the shop pays. `account` is where money would go ("UPI su•••@upi"), set only by the
 * owner in the dashboard; `verified` means the owner confirmed it with the supplier. The agent can
 * pay only a verified account, and can never add or change one.
 */
export type Supplier = { id: string; name: string; aliases: string[]; account: string | null; verified: boolean };
/** A wholesaler order not yet paid (nor being paid). totalPaise is what is left to pay: of ofPaise, when part of it was paid. */
export type SupplierOrderDue = { id: string; orderRef: string; totalPaise: Paise; ofPaise?: Paise; createdAt: string; goods?: string | null };
/** What the shop owes a supplier: orders to pay, newest first, and payment pages made but not paid yet. advancePaise: paid beyond every order, so it comes off the next one. */
export type SupplierAccount = { due: SupplierOrderDue[]; pages: { amountPaise: Paise; orderRef: string | null; goods: string | null }[]; advancePaise?: Paise };
/** An order the shop placed with a wholesaler, as Munshi recorded it. */
export type SupplierOrderRecord = {
  orderRef: string;
  supplier: string;
  quoteId: string;
  lines: SupplierOrder["lines"];
  totalPaise: Paise;
  deliverySlot: string | null;
  status: "confirmed" | "delivered" | "cancelled";
  orderedAt: string;
  deliveredAt: string | null;
};
/** A supplier payment. With Cashfree Easy Split it starts as a payment page (paymentUrl) the owner pays. */
/** How a supplier payment went. `via` "balance": Cashfree Payouts, from the shop's balance; "page": an Easy Split page the owner pays (then `reason` says why the balance didn't pay, if it was tried). */
export type SupplierPayout = { id: string; status: "pending" | "success" | "failed" | "reversed"; amountPaise: Paise; utr: string | null; reason: string | null; paymentUrl?: string | null; via?: "balance" | "page" };

export interface KhataStore {
  listCustomers(): Promise<Customer[]>;
  addCustomer(input: { name: string; phone?: string; language?: Language; aliases?: string[] }): Promise<Customer>;
  /** Changes a customer's name, aliases or phone; fields left out stay as they are. */
  updateCustomer(customerId: string, changes: { name?: string; aliases?: string[]; phone?: string }): Promise<Customer>;
  addLedgerEntry(input: { kind: LedgerKind; amountPaise: Paise; customerId?: string; note?: string; traceId?: string }): Promise<LedgerEntry>;
  balances(customerId?: string): Promise<Balance[]>;
  recentEntries(limit: number, customerId?: string): Promise<LedgerEntry[]>;
  /** Changes an entry's amount, or removes it (null), keeping the old one in the audit log. */
  correctLedgerEntry(entryId: string, amountPaise: Paise | null): Promise<void>;
  listProducts(): Promise<Product[]>;
  /** A new product with no stock yet. */
  addProduct(input: { name: string; unit: string }): Promise<Product>;
  moveStock(input: { productId: string; delta: number; reason: string }): Promise<Product>;
  /** The stock level at or below which a product counts as running low; null removes the alert. */
  setReorderLevel(productId: string, level: number | null): Promise<Product>;
  /** Tags a product with its HSN code and an official GST rate (null when it still needs choosing). */
  setProductGst(productId: string, tag: { hsn: string; gstRate: number | null; citation: string | null }): Promise<Product>;
  /** Creates a Cashfree link and records it. Only called after the owner approved. */
  createPaymentLink(input: { customer: Customer; amountPaise: Paise; purpose: string }): Promise<PaymentLink>;
  /** Creates an exact-amount UPI QR for a customer at the counter. Throws if Cashfree can't issue one. */
  createPaymentQr(input: { customer: Customer; amountPaise: Paise; purpose: string }): Promise<PaymentQr>;
  /** Asks Cashfree about open links and QRs and records anything paid. */
  checkPayments(customerId?: string): Promise<PaymentCheck>;
  remember(input: { fact: string; customerId?: string }): Promise<Memory>;
  /** Facts about one customer, or shop-wide facts when customerId is null. */
  memories(customerId: string | null): Promise<Memory[]>;
  forget(memoryId: string): Promise<boolean>;
  audit(action: string, details: Record<string, unknown>): Promise<void>;
  /** Keeps a confirmed wholesaler order. Saving the same order twice keeps one. */
  saveSupplierOrder(order: SupplierOrder & { quoteId: string }): Promise<void>;
  listSuppliers(): Promise<Supplier[]>;
  /** Orders to a supplier, by name as the wholesaler gave it, that nothing has paid yet. Newest first. */
  unpaidSupplierOrders(supplierName: string): Promise<SupplierOrderDue[]>;
  /** The same orders, with the payment pages still open: everything the shop owes them. */
  supplierAccount(supplierName: string): Promise<SupplierAccount>;
  /** The shop's latest orders with wholesalers, newest first. Optional: a store without it can't say where an order is. */
  recentSupplierOrders?(limit: number): Promise<SupplierOrderRecord[]>;
  /** How much of each product sold (product id → quantity) since a time: for planning stock. */
  soldSince?(since: Date): Promise<Map<string, number>>;
  /**
   * The latest payments to a supplier, newest first: how much, how they ended, and when (ISO time).
   * paidBy is set on money the owner gave themselves ("in cash"), not on Munshi's Cashfree payments.
   */
  recentSupplierPayouts?(supplierId: string): Promise<{ amountPaise: Paise; status: SupplierPayout["status"]; utr: string | null; at: string; paidBy?: string }[]>;
  /**
   * Writes down money the owner has already given a supplier themselves (cash, or from their own UPI
   * app). Moves no money, and Cashfree is never asked about it. It closes a payment page it makes
   * wrong (see pagesOverpaid) and returns the amounts of the pages closed. A supplier known only from
   * their orders (id null) gets a record with just their name, and no account to pay.
   */
  recordSupplierPayment(input: { supplier: { id: string | null; name: string }; amountPaise: Paise; paidBy: PaidBy }): Promise<{ entry: LedgerEntry; closedPages: Paise[] }>;
  /**
   * Starts paying a verified supplier through Cashfree Easy Split: a payment page the owner pays,
   * settled to the supplier's account. Only called after the owner approved.
   */
  paySupplier(input: { supplier: Supplier; amountPaise: Paise; supplierOrderId?: string }): Promise<SupplierPayout>;
  /** Keeps a chart Munshi drew, so the chat can show it. */
  saveChart(input: { title: string; png: Uint8Array }): Promise<{ id: string }>;
}

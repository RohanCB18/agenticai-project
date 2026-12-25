import type { Balance, Customer, KhataStore, LedgerEntry, Memory, PaymentCheck, PaymentLink, PaymentQr, Product, Supplier, SupplierPayout } from "../store";
import type { SupplierOrder } from "../supplier";
import { orderGoods, pagesOverpaid, paidByWords, supplierAccount } from "../supplier-account";

/** In-memory KhataStore for tests and evals. Mirrors the Supabase semantics. */
export class MemoryStore implements KhataStore {
  customers: Customer[] = [];
  entries: LedgerEntry[] = [];
  products: Product[] = [];
  links: PaymentLink[] = [];
  auditLog: { action: string; details: Record<string, unknown> }[] = [];
  private seq = 0;

  private id(prefix: string) {
    return `${prefix}_${++this.seq}`;
  }

  async listCustomers() {
    return this.customers;
  }

  async addCustomer(input: Parameters<KhataStore["addCustomer"]>[0]) {
    const c: Customer = { id: this.id("cus"), name: input.name, aliases: input.aliases ?? [], phone: input.phone ?? null, language: input.language ?? null };
    this.customers.push(c);
    return c;
  }

  async updateCustomer(customerId: string, changes: Parameters<KhataStore["updateCustomer"]>[1]) {
    const customer = this.customers.find((c) => c.id === customerId);
    if (!customer) throw new Error(`No customer ${customerId}`);
    Object.assign(customer, Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)));
    return customer;
  }

  /** Back-dates an entry, for tests about history over time. */
  async addPastEntry(input: Parameters<KhataStore["addLedgerEntry"]>[0], daysAgo: number) {
    const entry = await this.addLedgerEntry(input);
    entry.createdAt = new Date(Date.now() - daysAgo * 86_400_000).toISOString();
    // Keep the ledger in time order, as the database returns it.
    this.entries.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return entry;
  }

  async addLedgerEntry(input: Parameters<KhataStore["addLedgerEntry"]>[0]) {
    const e: LedgerEntry = {
      id: this.id("led"),
      kind: input.kind,
      amountPaise: input.amountPaise,
      customerId: input.customerId ?? null,
      note: input.note ?? null,
      createdAt: new Date().toISOString(),
    };
    this.entries.push(e);
    return e;
  }

  async balances(customerId?: string): Promise<Balance[]> {
    return this.customers
      .filter((c) => !customerId || c.id === customerId)
      .map((c) => {
        const mine = this.entries.filter((e) => e.customerId === c.id);
        const outstandingPaise = mine.reduce(
          (sum, e) => sum + (e.kind === "credit_given" ? e.amountPaise : e.kind === "payment_received" ? -e.amountPaise : 0),
          0,
        );
        // Like the customer_balances view: the latest credit and payment, or null.
        const latest = (kind: string) => mine.filter((e) => e.kind === kind).map((e) => e.createdAt).sort().at(-1) ?? null;
        return { customerId: c.id, name: c.name, outstandingPaise, lastCreditAt: latest("credit_given"), lastPaymentAt: latest("payment_received") };
      });
  }

  async recentEntries(limit: number, customerId?: string) {
    return this.entries.filter((e) => !customerId || e.customerId === customerId).slice(-limit).reverse();
  }

  async correctLedgerEntry(entryId: string, amountPaise: number | null) {
    const entry = this.entries.find((e) => e.id === entryId);
    if (!entry) throw new Error(`No entry ${entryId}`);
    this.auditLog.push({ action: "ledger_entry_corrected", details: { entryId, kind: entry.kind, was: entry.amountPaise, now: amountPaise } });
    if (amountPaise === null) this.entries = this.entries.filter((e) => e.id !== entryId);
    else entry.amountPaise = amountPaise;
  }

  async listProducts() {
    return this.products;
  }

  async addProduct({ name, unit }: { name: string; unit: string }) {
    const product: Product = { id: this.id("prd"), name, aliases: [], unit, stockQty: 0, reorderLevel: null, pricePaise: null };
    this.products.push(product);
    return product;
  }

  async moveStock({ productId, delta }: { productId: string; delta: number; reason: string }) {
    const p = this.products.find((x) => x.id === productId);
    if (!p) throw new Error(`No product ${productId}`);
    p.stockQty += delta;
    return p;
  }

  linkFails = false;

  async createPaymentLink({ amountPaise }: Parameters<KhataStore["createPaymentLink"]>[0]) {
    if (this.linkFails) throw new Error("Cashfree create link didn't answer within 15 s");
    const link: PaymentLink = { id: this.id("link"), url: `https://payments-test.cashfree.com/links/${this.seq}`, amountPaise, status: "ACTIVE", expiresAt: null, customerNotified: false };
    this.links.push(link);
    return link;
  }

  qrFails = false;
  qrs: PaymentQr[] = [];
  nextCheck: PaymentCheck = { paidPaise: 0, stillOpen: 0 };

  async createPaymentQr({ amountPaise }: Parameters<KhataStore["createPaymentQr"]>[0]) {
    if (this.qrFails) throw new Error("Cashfree can't issue QRs on this account");
    const qr: PaymentQr = { id: this.id("qr"), amountPaise, expiresAt: new Date(Date.now() + 20 * 60_000).toISOString() };
    this.qrs.push(qr);
    return qr;
  }

  async checkPayments() {
    return this.nextCheck;
  }

  facts: Memory[] = [];

  async remember({ fact, customerId }: { fact: string; customerId?: string }) {
    const memory: Memory = { id: this.id("mem"), fact, customerId: customerId ?? null, createdAt: new Date().toISOString() };
    this.facts.push(memory);
    return memory;
  }

  async memories(customerId: string | null) {
    return this.facts.filter((m) => m.customerId === customerId);
  }

  async forget(memoryId: string) {
    const before = this.facts.length;
    this.facts = this.facts.filter((m) => m.id !== memoryId);
    return this.facts.length < before;
  }

  async audit(action: string, details: Record<string, unknown>) {
    this.auditLog.push({ action, details });
  }

  async setReorderLevel(productId: string, level: number | null) {
    const product = this.products.find((p) => p.id === productId);
    if (!product) throw new Error(`No product ${productId}`);
    product.reorderLevel = level;
    return product;
  }

  async setProductGst(productId: string, tag: { hsn: string; gstRate: number | null; citation: string | null }) {
    const product = this.products.find((p) => p.id === productId);
    if (!product) throw new Error(`No product ${productId}`);
    Object.assign(product, { hsn: tag.hsn, gstRate: tag.gstRate, gstCitation: tag.citation });
    return product;
  }

  /** Set by tests that need sales: how much of each product (by id) sold since a time. */
  soldSince?: KhataStore["soldSince"];

  supplierOrders: (SupplierOrder & { quoteId: string })[] = [];

  async saveSupplierOrder(order: SupplierOrder & { quoteId: string }) {
    if (!this.supplierOrders.some((o) => o.supplier === order.supplier && o.orderId === order.orderId)) this.supplierOrders.push(order);
  }

  suppliers: Supplier[] = [];
  payouts: (SupplierPayout & { supplierId: string; supplierOrderId?: string; at?: string })[] = [];
  /** What a new supplier payment is: a payment page by default; tests set "success" or "failed". */
  payoutStatus: SupplierPayout["status"] = "pending";
  payoutFails = false;
  /** How a pending payment goes: from the balance (on its way) or a page to pay, the fallback. */
  payoutVia: "balance" | "page" = "page";
  /** Why the balance didn't pay, when a page is the fallback. */
  balanceFailed: string | null = null;

  async listSuppliers() {
    return this.suppliers;
  }

  /** What the owner gave a supplier themselves: ledger entries Cashfree didn't write. */
  private outside(supplierIds: Set<string>) {
    return this.entries.filter((e) => e.kind === "supplier_payment" && e.source !== "webhook" && e.supplierId && supplierIds.has(e.supplierId));
  }

  async recentSupplierPayouts(supplierId: string) {
    const payouts = this.payouts
      .filter((p) => p.supplierId === supplierId)
      .reverse()
      .slice(0, 3)
      .map((p) => ({ amountPaise: p.amountPaise, status: p.status, utr: p.utr, at: p.at ?? new Date().toISOString() }));
    const given = this.outside(new Set([supplierId]))
      .slice(-3)
      .reverse()
      .map((e) => ({ amountPaise: e.amountPaise, status: "success" as const, utr: null, at: e.createdAt, paidBy: paidByWords(e.note) }));
    return [...given, ...payouts].sort((a, b) => b.at.localeCompare(a.at));
  }

  async recordSupplierPayment({ supplier, amountPaise, paidBy }: Parameters<KhataStore["recordSupplierPayment"]>[0]) {
    let id = supplier.id;
    if (!id) {
      id = this.id("sup");
      this.suppliers.push({ id, name: supplier.name, aliases: [], account: null, verified: false });
    }
    const wrong = pagesOverpaid(await this.supplierAccount(supplier.name), amountPaise);
    const entry = await this.addLedgerEntry({ kind: "supplier_payment", amountPaise, note: paidBy });
    entry.supplierId = id;
    const closedPages: number[] = [];
    for (const amount of wrong) {
      const page = this.payouts.find((p) => p.supplierId === id && p.status === "pending" && p.paymentUrl && p.amountPaise === amount);
      if (!page) continue;
      page.status = "failed";
      closedPages.push(amount);
    }
    return { entry, closedPages };
  }

  /** Test hooks: when an order was placed and, once it came, when it was delivered. */
  supplierOrderTimes = new Map<string, { orderedAt: string; deliveredAt?: string }>();

  async recentSupplierOrders(limit: number) {
    return this.supplierOrders
      .slice()
      .reverse()
      .slice(0, limit)
      .map((o) => {
        const times = this.supplierOrderTimes.get(o.orderId);
        return {
          orderRef: o.orderId,
          supplier: o.supplier,
          quoteId: o.quoteId,
          lines: o.lines,
          totalPaise: o.totalPaise,
          deliverySlot: o.deliverySlot,
          status: (times?.deliveredAt ? "delivered" : "confirmed") as "delivered" | "confirmed",
          orderedAt: times?.orderedAt ?? new Date().toISOString(),
          deliveredAt: times?.deliveredAt ?? null,
        };
      });
  }

  async unpaidSupplierOrders(supplierName: string) {
    return (await this.supplierAccount(supplierName)).due;
  }

  async supplierAccount(supplierName: string) {
    const isThem = (name: string) => name.toLowerCase() === supplierName.toLowerCase();
    const ids = new Set(this.suppliers.filter((s) => isThem(s.name)).map((s) => s.id));
    const now = new Date().toISOString();
    return supplierAccount(
      this.supplierOrders
        .filter((o) => isThem(o.supplier))
        .map((o) => ({ id: o.orderId, orderRef: o.orderId, totalPaise: o.totalPaise, createdAt: this.supplierOrderTimes.get(o.orderId)?.orderedAt ?? now, goods: orderGoods(o.lines) })),
      [
        ...this.payouts.filter((p) => ids.has(p.supplierId)).map((p) => ({ orderId: p.supplierOrderId ?? null, amountPaise: p.amountPaise, status: p.status, hasPage: Boolean(p.paymentUrl) })),
        ...this.outside(ids).map((e) => ({ orderId: null, amountPaise: e.amountPaise, status: "success" as const, hasPage: false })),
      ],
    );
  }

  charts: { id: string; title: string; png: Uint8Array }[] = [];

  async saveChart({ title, png }: { title: string; png: Uint8Array }) {
    const chart = { id: this.id("chart"), title, png };
    this.charts.push(chart);
    return { id: chart.id };
  }

  async paySupplier({ supplier, amountPaise, supplierOrderId }: Parameters<KhataStore["paySupplier"]>[0]) {
    if (this.payoutFails) throw new Error("Cashfree create link didn't answer within 15 s");
    const payout = {
      id: this.id("pay"),
      supplierId: supplier.id,
      supplierOrderId,
      status: this.payoutStatus,
      amountPaise,
      utr: this.payoutStatus === "success" ? "UTR123" : null,
      reason: this.payoutStatus === "failed" ? "Invalid beneficiary account" : this.balanceFailed,
      paymentUrl: this.payoutStatus === "pending" && this.payoutVia === "page" ? `https://payments-test.cashfree.com/links/${supplier.id}` : null,
      via: this.payoutStatus === "pending" ? this.payoutVia : ("balance" as const),
    };
    this.payouts.push(payout);
    return payout;
  }
}

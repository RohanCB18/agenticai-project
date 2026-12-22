"use client";

import {
  type FormEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  Banknote,
  Camera,
  CheckCircle2,
  HandCoins,
  PackageOpen,
  Plus,
  Printer,
  QrCode,
  Search,
  X,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { BillPanel, type BillPanelLine } from "@/components/ui/bill-panel";
import ClickSpark from "@/components/ui/click-spark";
import { GoodsPicture } from "@/components/ui/goods-picture";
import { button as kitButton, field } from "@/components/ui/kit";
import { Confetti, NumberTicker } from "@/components/ui/motion";
import { Receipt } from "@/components/ui/receipt";
import {
  isWeighed,
  lineAmount,
  looksLikeBarcode,
  quickQuantities,
  rupees,
} from "@/lib/counter-bill";
import { goodsOf } from "@/lib/goods";
import { orderNumber } from "@/lib/order-tracking";
import { AISLES } from "@/lib/shop";
import { cn } from "@/lib/utils";
import { cancelBill, checkout, linkBarcode, saleStatus } from "./actions";

export type TillProduct = {
  id: string;
  name: string;
  aliases: string[];
  unit: string;
  stock: number;
  alertAt: number;
  pricePaise: number | null;
  barcode: string | null;
};
export type TillCustomer = { id: string; name: string };

type Line = { productId: string; quantity: number; pricePaise: number | null };
type Screen =
  | { kind: "bill" }
  | { kind: "udhaar" }
  | { kind: "upi"; saleId: string; totalPaise: number; qr: string; url: string }
  | {
      kind: "paid";
      saleId: string;
      at: string;
      stamp: "PAID" | "UDHAAR";
      totalPaise: number;
      how: string;
      low: string[];
      asking: boolean;
    };

const button = kitButton({ variant: "secondary", size: "sm" });
const primary = kitButton({ size: "lg", className: "rounded-xl" });
const card = "rounded-2xl bg-surface";

/** The colour behind each aisle's goods, like its shelf strip. */
const SHELF: Record<string, string> = {
  dairy: "#dcebfa",
  veg: "#dcf1dc",
  staples: "#fbeccb",
  oil: "#ffe3c4",
  snacks: "#ffe0d6",
  drinks: "#e9e1f7",
  home: "#d6f0ef",
  care: "#fbdde8",
  more: "#e6e9ef",
};

/** A picture on its way from the shelf to the bill. */
type Flight = {
  key: number;
  picture: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
};
const amount = (n: number) => Number(n.toFixed(3));
const billTime = () =>
  new Date().toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

/**
 * The counter: scan or tap what the customer buys, take the payment, and the bill takes it out of
 * stock. A USB or Bluetooth barcode scanner types into the search box and presses Enter; the
 * camera button reads codes with the phone's camera.
 */
export function Till({
  shopName,
  products,
  customers,
}: {
  shopName: string;
  products: TillProduct[];
  customers: TillCustomer[];
}) {
  const [catalog, setCatalog] = useState(products);
  const [lines, setLines] = useState<Line[]>([]);
  const [query, setQuery] = useState("");
  const [screen, setScreen] = useState<Screen>({ kind: "bill" });
  const [unknownCode, setUnknownCode] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [customerId, setCustomerId] = useState("");
  const [pending, startTransition] = useTransition();
  const search = useRef<HTMLInputElement>(null);
  const billRef = useRef<HTMLElement>(null);
  const [aisle, setAisle] = useState("all");
  const [touched, setTouched] = useState<string | null>(null);
  const [flights, setFlights] = useState<Flight[]>([]);
  const flightKey = useRef(0);
  const reduce = useReducedMotion();

  const byId = useMemo(() => new Map(catalog.map((p) => [p.id, p])), [catalog]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || looksLikeBarcode(q))
      return aisle === "all"
        ? catalog
        : catalog.filter((p) => goodsOf(p.name, p.aliases).aisle === aisle);
    // Searching looks through the whole shop, whichever aisle is open.
    return catalog.filter((p) =>
      [p.name, ...p.aliases].some((name) => name.toLowerCase().includes(q)),
    );
  }, [catalog, query, aisle]);
  const aisles = useMemo(() => {
    const stocked = new Set(catalog.map((p) => goodsOf(p.name, p.aliases).aisle));
    return AISLES.filter((a) => stocked.has(a.id));
  }, [catalog]);

  const totalPaise = lines.reduce(
    (sum, l) => sum + lineAmount(l.quantity, l.pricePaise ?? 0),
    0,
  );
  const ready =
    lines.length > 0 &&
    lines.every((l) => l.quantity > 0 && (l.pricePaise ?? 0) > 0) &&
    totalPaise >= 100;

  const billLines = lines.flatMap<BillPanelLine>((line) => {
    const p = byId.get(line.productId);
    if (!p) return [];
    const weighed = isWeighed(p.unit);
    const small = /^(g|ml)/i.test(p.unit);
    return {
      id: p.id,
      name: p.name,
      aliases: p.aliases,
      unit: p.unit,
      quantity: line.quantity,
      pricePaise: line.pricePaise,
      amountPaise: lineAmount(line.quantity, line.pricePaise ?? 0),
      step: weighed ? (small ? 50 : 0.25) : 1,
      quick: weighed ? quickQuantities(p.unit) : undefined,
      warning:
        line.quantity > p.stock
          ? `Munshi has only ${amount(p.stock)} ${p.unit} on record; the bill still goes through.`
          : undefined,
    };
  });

  const focusSearch = () => window.setTimeout(() => search.current?.focus(), 0);

  const add = useCallback((product: TillProduct, quantity = 1) => {
    setLines((current) => {
      const at = current.findIndex((l) => l.productId === product.id);
      if (at === -1)
        return [
          ...current,
          { productId: product.id, quantity, pricePaise: product.pricePaise },
        ];
      return current.map((l, i) =>
        i === at ? { ...l, quantity: amount(l.quantity + quantity) } : l,
      );
    });
    setQuery("");
    setNotice(null);
    setTouched(product.id);
    focusSearch();
  }, []);

  /** A tap on the shelf: the goods go on the bill, and their picture flies there. */
  function pick(product: TillProduct, event: MouseEvent<HTMLElement>) {
    add(product);
    const picture = event.currentTarget.querySelector("img");
    const bill = billRef.current;
    if (reduce || !picture || !bill) return;
    const a = picture.getBoundingClientRect();
    const b = bill.getBoundingClientRect();
    if (b.top > window.innerHeight) return; // on a phone the bill is further down the page
    setFlights((current) => [
      ...current.slice(-5),
      {
        key: ++flightKey.current,
        picture: goodsOf(product.name, product.aliases).picture,
        from: { x: a.left, y: a.top },
        to: { x: b.left + 12, y: Math.min(b.top + 64 + lines.length * 62, window.innerHeight - 220) },
      },
    ]);
  }

  /** A code from the scanner or camera: its product goes on the bill; a new code gets linked once. */
  const scanned = useCallback(
    (raw: string) => {
      const code = raw.trim();
      const product = catalog.find((p) => p.barcode === code);
      if (product) return add(product);
      if (looksLikeBarcode(code)) {
        setUnknownCode(code);
        setQuery("");
        return;
      }
      setNotice(`No product with the code ${code}.`);
    },
    [add, catalog],
  );

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    const text = query.trim();
    if (!text) return;
    if (looksLikeBarcode(text) || catalog.some((p) => p.barcode === text))
      return scanned(text);
    if (shown.length === 1) add(shown[0]!);
  }

  const setLine = (productId: string, change: Partial<Line>) => {
    setTouched(productId);
    setLines((current) =>
      current.map((l) => (l.productId === productId ? { ...l, ...change } : l)),
    );
  };
  const removeLine = (productId: string) =>
    setLines((current) => current.filter((l) => l.productId !== productId));

  function pay(method: "upi" | "cash" | "udhaar") {
    setNotice(null);
    startTransition(async () => {
      const result = await checkout({
        lines: lines.map((l) => ({
          productId: l.productId,
          quantity: l.quantity,
          pricePaise: l.pricePaise ?? 0,
        })),
        method,
        customerId: method === "udhaar" ? customerId : null,
      });
      if ("error" in result) return setNotice(result.error);
      rememberPrices();
      if (result.status === "open")
        return setScreen({
          kind: "upi",
          saleId: result.saleId,
          totalPaise: result.totalPaise,
          qr: result.qr,
          url: result.url,
        });
      const who =
        customers.find((c) => c.id === customerId)?.name ?? "the customer";
      setScreen({
        kind: "paid",
        saleId: result.saleId,
        at: billTime(),
        stamp: method === "udhaar" ? "UDHAAR" : "PAID",
        totalPaise: result.totalPaise,
        how: method === "cash" ? "Cash received" : `Added to ${who}'s udhaar`,
        low: result.low,
        asking: result.asking,
      });
      takeFromStock();
    });
  }

  /** Prices typed at the counter are saved with the product, so the next bill has them. */
  function rememberPrices() {
    setCatalog((current) =>
      current.map((p) => ({
        ...p,
        pricePaise:
          lines.find((l) => l.productId === p.id)?.pricePaise ?? p.pricePaise,
      })),
    );
  }
  /** The screen's stock figures follow the bill, as the database just did. */
  function takeFromStock() {
    setCatalog((current) =>
      current.map((p) => ({
        ...p,
        stock: amount(
          p.stock - (lines.find((l) => l.productId === p.id)?.quantity ?? 0),
        ),
      })),
    );
  }

  // A UPI bill on screen: ask every 3 seconds whether Cashfree has the payment.
  const upiSale = screen.kind === "upi" ? screen : null;
  useEffect(() => {
    if (!upiSale) return;
    let stopped = false;
    const timer = window.setInterval(async () => {
      const result = await saleStatus(upiSale.saleId);
      if (stopped || "error" in result) return;
      if (result.status === "paid") {
        setScreen({
          kind: "paid",
          saleId: upiSale.saleId,
          at: billTime(),
          stamp: "PAID",
          totalPaise: upiSale.totalPaise,
          how: "Paid by UPI",
          low: result.low,
          asking: result.asking,
        });
        takeFromStock();
      } else if (result.status === "cancelled") {
        setScreen({ kind: "bill" });
        setNotice("That payment page was closed. Nothing was recorded.");
      }
    }, 3000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
    // takeFromStock reads the bill that was paid; the timer is only reset for a new sale.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [upiSale?.saleId]);

  function newBill() {
    setLines([]);
    setScreen({ kind: "bill" });
    setCustomerId("");
    setNotice(null);
    focusSearch();
  }

  if (screen.kind === "upi") {
    return (
      <section
        className={cn(
          card,
          "m-auto flex w-full max-w-sm animate-rise flex-col items-center gap-4 p-6 text-center shadow-lift",
        )}
      >
        <p className="flex items-center gap-2 text-sm font-medium text-accent">
          <QrCode className="size-4" /> Customer scans to pay
        </p>
        <p className="font-display text-5xl font-semibold tracking-tight tabular-nums">
          {rupees(screen.totalPaise)}
        </p>
        <div className="relative rounded-3xl bg-marigold p-1.5">
          {/* eslint-disable-next-line @next/next/no-img-element -- a data URL made on the server */}
          <img
            src={screen.qr}
            alt={`QR code to pay ${rupees(screen.totalPaise)}`}
            width={256}
            height={256}
            className="rounded-[20px] bg-white p-3"
          />
        </div>
        <p className="flex items-center gap-2 text-sm text-muted" role="status">
          <span className="size-3.5 shrink-0 animate-spin rounded-full border-2 border-accent/30 border-t-accent" />
          Waiting for the payment… The stock goes down as soon as Cashfree
          confirms it.
        </p>
        <a
          href={screen.url}
          target="_blank"
          rel="noreferrer"
          className="text-sm text-accent underline-offset-4 hover:underline"
        >
          Open the payment page on this device
        </a>
        <button
          className={button}
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              await cancelBill(screen.saleId);
              setScreen({ kind: "bill" });
              setNotice("Bill cancelled. Nothing was recorded.");
            })
          }
        >
          Cancel this payment
        </button>
      </section>
    );
  }

  if (screen.kind === "paid") {
    return (
      <div className="mx-auto grid w-full max-w-sm items-start gap-6 px-4 py-6 md:max-w-3xl md:grid-cols-2">
        <section
          className={cn(
            card,
            "relative flex animate-rise flex-col items-center gap-3 p-8 text-center shadow-lift md:sticky md:top-6",
          )}
        >
          {screen.stamp === "PAID" && <Confetti className="bottom-auto h-32" />}
          <span className="relative grid size-16 animate-pop place-items-center rounded-full bg-success-soft text-success">
            <span className="absolute inset-0 animate-ping rounded-full bg-success/20 [animation-iteration-count:2]" />
            <CheckCircle2 className="relative size-8" />
          </span>
          <p className="font-display text-4xl font-semibold tracking-tight tabular-nums">
            {rupees(screen.totalPaise)}
          </p>
          <p className="text-muted">{screen.how}. Stock updated.</p>
          {screen.low.length > 0 && (
            <p className="rounded-xl bg-warn-soft px-3.5 py-2.5 text-left text-sm">
              📦 Running low: {screen.low.join(", ")}.{" "}
              {screen.asking
                ? "Munshi is asking you on your chat app whether to restock."
                : "Connect Telegram on the dashboard, and Munshi will ask you there whether to restock."}
            </p>
          )}
          <button
            className={cn(primary, "mt-2 w-full")}
            onClick={newBill}
            autoFocus
          >
            <Plus className="size-5" /> New bill
          </button>
          <button
            className={kitButton({
              variant: "secondary",
              size: "lg",
              className: "w-full rounded-xl",
            })}
            onClick={() => window.print()}
          >
            <Printer className="size-5" /> Print receipt
          </button>
        </section>
        <Receipt
          storeName={shopName}
          billNumber={orderNumber(screen.saleId)}
          at={screen.at}
          items={billLines.map((l) => ({
            ...l,
            pricePaise: l.pricePaise ?? 0,
          }))}
          totalPaise={screen.totalPaise}
          stamp={screen.stamp}
          how={screen.how}
        />
      </div>
    );
  }

  return (
    <div className="grid flex-1 lg:h-dvh lg:flex-none lg:grid-cols-[minmax(0,1fr)_348px] lg:grid-rows-[minmax(0,1fr)]">
      <section className="flex min-h-0 min-w-0 flex-col gap-2.5 px-4 pt-3 sm:px-5">
        <form onSubmit={submitSearch} className="flex gap-2">
          <h1 className="sr-only">Counter</h1>
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-muted" />
            <input
              ref={search}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className={cn(field, "h-11 border-transparent pl-10 text-base")}
              placeholder="Scan a barcode or type a product"
              aria-label="Scan a barcode or search products"
              autoFocus
              autoComplete="off"
              enterKeyHint="go"
            />
          </div>
          <button
            type="button"
            className={kitButton({
              variant: "secondary",
              className: "h-11 border-transparent px-3.5",
            })}
            onClick={() => setScanning(true)}
            aria-label="Scan with the camera"
          >
            <Camera className="size-[18px]" />{" "}
            <span className="hidden sm:inline">Scan</span>
          </button>
        </form>
        {aisles.length > 1 && (
          <div
            className="no-scrollbar -mx-4 flex shrink-0 gap-1.5 overflow-x-auto px-4 sm:-mx-5 sm:px-5"
            role="group"
            aria-label="Aisles"
          >
            {[{ id: "all", name: "All goods" }, ...aisles].map((a) => (
              <button
                key={a.id}
                type="button"
                aria-pressed={aisle === a.id}
                onClick={() => {
                  setAisle(a.id);
                  setQuery("");
                }}
                className={cn(
                  "h-8 shrink-0 rounded-lg px-3 text-[15px] whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent",
                  aisle === a.id
                    ? "bg-ink font-medium text-white"
                    : "bg-surface text-ink hover:bg-accent-soft",
                )}
              >
                {a.name}
              </button>
            ))}
          </div>
        )}
        {notice && (
          <p
            className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm text-danger"
            role="alert"
          >
            {notice}
          </p>
        )}
        {unknownCode && (
          <LinkBarcode
            code={unknownCode}
            products={catalog}
            onCancel={() => {
              setUnknownCode(null);
              focusSearch();
            }}
            onLinked={(product) => {
              setCatalog((current) =>
                current.map((p) =>
                  p.id === product.id
                    ? { ...p, barcode: unknownCode }
                    : p.barcode === unknownCode
                      ? { ...p, barcode: null }
                      : p,
                ),
              );
              setUnknownCode(null);
              add({ ...product, barcode: unknownCode });
            }}
          />
        )}
        {catalog.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line px-6 py-10 text-center text-muted">
            No products yet. Send Munshi a photo of a supplier bill, or say
            &ldquo;Maggi naya product hai, 20 packet aaye&rdquo;.
          </p>
        ) : (
          <ClickSpark
            sparkColor={["#a11a31", "#ffb71b", "#1d3aa8"]}
            sparkCount={9}
            sparkRadius={34}
            className="min-h-0 flex-1"
          >
            <ul className="grid h-full auto-rows-max grid-cols-[repeat(auto-fill,minmax(136px,1fr))] gap-2 p-0.5 pb-4 lg:overflow-y-auto lg:overscroll-contain">
              <AnimatePresence mode="popLayout" initial={false}>
                {shown.map((p) => {
                  const low = p.stock <= p.alertAt;
                  const inBill = lines.find((l) => l.productId === p.id);
                  return (
                    <motion.li
                      key={p.id}
                      layout
                      initial={{ opacity: 0, scale: 0.92 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.92 }}
                      transition={{ type: "spring", stiffness: 520, damping: 38 }}
                    >
                      <button
                        type="button"
                        onClick={(e) => pick(p, e)}
                        className={cn(
                          "group relative flex h-full w-full flex-col overflow-hidden rounded-xl bg-surface text-left outline-none transition-shadow hover:shadow-lift focus-visible:ring-2 focus-visible:ring-accent",
                          inBill && "ring-2 ring-accent",
                        )}
                      >
                        <span
                          className="grid h-[68px] place-items-center"
                          style={{
                            background: SHELF[goodsOf(p.name, p.aliases).aisle],
                          }}
                        >
                          <GoodsPicture
                            name={p.name}
                            aliases={p.aliases}
                            size={56}
                            className="transition-transform duration-200 group-hover:scale-110 group-active:scale-90"
                          />
                        </span>
                        {inBill && (
                          <span
                            key={inBill.quantity}
                            className="absolute top-1.5 right-1.5 grid h-6 min-w-6 animate-pop place-items-center rounded-md bg-accent px-1.5 text-sm font-bold text-on-accent tabular-nums"
                          >
                            {amount(inBill.quantity)}
                          </span>
                        )}
                        <span className="flex flex-1 flex-col px-2.5 pt-1.5 pb-2">
                          <span
                            className="truncate text-[15px] leading-snug font-medium"
                            title={p.name}
                          >
                            {p.name}
                          </span>
                          <span className="flex items-baseline justify-between gap-1">
                            {p.pricePaise ? (
                              <span className="text-base font-bold">
                                {rupees(p.pricePaise)}
                              </span>
                            ) : (
                              <span className="text-sm text-muted">
                                No price
                              </span>
                            )}
                            <span
                              className={cn(
                                "truncate text-sm",
                                low ? "font-semibold text-danger" : "text-muted",
                              )}
                            >
                              {amount(p.stock)} {p.unit}
                            </span>
                          </span>
                        </span>
                      </button>
                    </motion.li>
                  );
                })}
              </AnimatePresence>
              {shown.length === 0 && (
                <li className="col-span-full py-8 text-muted">
                  Nothing called &ldquo;{query}&rdquo;. Tell Munshi about it to
                  add it.
                </li>
              )}
            </ul>
          </ClickSpark>
        )}
      </section>

      <section
        ref={billRef}
        className="flex min-h-0 scroll-mt-14 flex-col lg:border-l lg:border-line"
        aria-label="The bill"
      >
        <BillPanel
          className="flex-1"
          lines={billLines}
          totalPaise={totalPaise}
          activeId={touched}
          onQuantity={(id, quantity) => setLine(id, { quantity })}
          onPrice={(id, pricePaise) => setLine(id, { pricePaise })}
          onRemove={removeLine}
          onClear={() => {
            setLines([]);
            setScreen({ kind: "bill" });
            focusSearch();
          }}
        >
          {screen.kind === "udhaar" ? (
            <div className="flex flex-col gap-2">
              <select
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className={cn(field, "h-11 py-0")}
                aria-label="Whose udhaar?"
              >
                <option value="">Whose udhaar?</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <div className="flex gap-2">
                <button
                  className={kitButton({
                    variant: "secondary",
                    size: "lg",
                    className: "rounded-xl px-4",
                  })}
                  onClick={() => setScreen({ kind: "bill" })}
                >
                  Back
                </button>
                <button
                  className={cn(primary, "min-w-0 flex-1 px-3")}
                  disabled={!ready || !customerId || pending}
                  onClick={() => pay("udhaar")}
                >
                  {pending ? "Saving…" : "Add to udhaar"}
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-[1.35fr_1fr_1fr] gap-2">
              <button
                className={cn(primary, "gap-1.5 px-2")}
                disabled={!ready || pending}
                onClick={() => pay("upi")}
              >
                <QrCode className="size-5" /> UPI
              </button>
              <button
                className={kitButton({
                  variant: "secondary",
                  size: "lg",
                  className: "gap-1.5 rounded-xl px-2",
                })}
                disabled={!ready || pending}
                onClick={() => pay("cash")}
              >
                <Banknote className="size-5" /> Cash
              </button>
              <button
                className={kitButton({
                  variant: "secondary",
                  size: "lg",
                  className: "gap-1.5 rounded-xl px-2",
                })}
                disabled={!ready || pending || customers.length === 0}
                onClick={() => setScreen({ kind: "udhaar" })}
              >
                <HandCoins className="size-5" /> Udhaar
              </button>
            </div>
          )}
          {lines.length > 0 && !ready && (
            <p className="mt-2 text-sm text-danger" role="status">
              Every item needs a price.
            </p>
          )}
        </BillPanel>
      </section>

      <div aria-hidden className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
        {flights.map((f) => (
          <motion.img
            key={f.key}
            src={f.picture}
            alt=""
            width={56}
            height={56}
            className="absolute top-0 left-0"
            initial={{ x: f.from.x, y: f.from.y, scale: 1, opacity: 1 }}
            animate={{
              x: f.to.x,
              y: [f.from.y, Math.min(f.from.y, f.to.y) - 60, f.to.y],
              scale: 0.6,
              opacity: [1, 1, 0.2],
              rotate: 14,
            }}
            transition={{ duration: 0.5, ease: "easeInOut" }}
            onAnimationComplete={() =>
              setFlights((current) => current.filter((x) => x.key !== f.key))
            }
          />
        ))}
      </div>

      {/* On a phone the bill is below the products: keep the total in reach. */}
      {lines.length > 0 && (
        <div className="fixed inset-x-0 bottom-16 z-40 flex items-center justify-between gap-3 border-t border-line bg-surface px-4 py-2.5 shadow-lift md:bottom-0 md:left-[88px] lg:hidden">
          <NumberTicker
            value={totalPaise}
            kind="inr"
            className="font-display text-xl font-semibold"
          />
          <span className="text-sm text-muted">
            {lines.length} item{lines.length === 1 ? "" : "s"}
          </span>
          <button
            className={primary}
            onClick={() =>
              billRef.current?.scrollIntoView({
                behavior: "smooth",
                block: "start",
              })
            }
          >
            Bill and pay
          </button>
        </div>
      )}
      {lines.length > 0 && <div className="h-16 lg:hidden" aria-hidden />}

      {scanning && (
        <CameraScanner
          onClose={() => {
            setScanning(false);
            focusSearch();
          }}
          onCode={(code) => {
            setScanning(false);
            scanned(code);
          }}
        />
      )}
    </div>
  );
}

/** A barcode Munshi hasn't seen: the owner says which product it is, once. */
function LinkBarcode({
  code,
  products,
  onCancel,
  onLinked,
}: {
  code: string;
  products: TillProduct[];
  onCancel: () => void;
  onLinked: (product: TillProduct) => void;
}) {
  const [productId, setProductId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex animate-rise flex-col gap-3 rounded-2xl border border-accent/40 bg-surface p-4 shadow-lift ring-4 ring-accent/10">
      <p className="flex items-start gap-2 text-sm">
        <PackageOpen className="mt-0.5 size-4 shrink-0 text-accent" />
        <span>
          New barcode{" "}
          <span className="rounded bg-accent-soft px-1.5 py-0.5 font-mono text-accent">
            {code}
          </span>
          . Which product is it? Munshi remembers it for next time.
        </span>
      </p>
      <select
        value={productId}
        onChange={(e) => setProductId(e.target.value)}
        className={field}
        aria-label="Product for this barcode"
      >
        <option value="">Choose a product</option>
        {products.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} ({p.unit})
          </option>
        ))}
      </select>
      {error && <p className="text-sm text-danger">{error}</p>}
      <div className="flex gap-2">
        <button
          className={primary}
          disabled={!productId || pending}
          onClick={() =>
            startTransition(async () => {
              const result = await linkBarcode(productId, code);
              if ("error" in result) return setError(result.error);
              const product = products.find((p) => p.id === productId);
              if (product) onLinked(product);
            })
          }
        >
          {pending ? "Saving…" : "Save and add to bill"}
        </button>
        <button className={button} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

type Detector = {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
};

/** Reads a barcode with the phone's camera: the browser's own reader where there is one (Chrome on Android), else a WebAssembly one. */
function CameraScanner({
  onCode,
  onClose,
}: {
  onCode: (code: string) => void;
  onClose: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const done = useRef(onCode);
  useEffect(() => {
    done.current = onCode;
  }, [onCode]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    let timer: number | undefined;
    (async () => {
      try {
        const native = (
          window as unknown as { BarcodeDetector?: new () => Detector }
        ).BarcodeDetector;
        let detector: Detector;
        if (native) detector = new native();
        else {
          const { BarcodeDetector } = await import("barcode-detector/ponyfill");
          detector = new BarcodeDetector({
            formats: [
              "ean_13",
              "ean_8",
              "upc_a",
              "upc_e",
              "code_128",
              "code_39",
              "itf",
            ],
          });
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
          audio: false,
        });
        if (stopped || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const look = async () => {
          if (stopped || !video.current) return;
          try {
            const [found] = await detector.detect(video.current);
            if (found?.rawValue) {
              stopped = true;
              return done.current(found.rawValue);
            }
          } catch {
            // a frame that couldn't be read: try the next one
          }
          timer = window.setTimeout(look, 200);
        };
        void look();
      } catch (problem) {
        setError(
          problem instanceof Error && problem.name === "NotAllowedError"
            ? "Allow the camera to scan barcodes."
            : "The camera couldn't start on this device. Type the code instead.",
        );
      }
    })();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-black/85 p-4 backdrop-blur-sm"
      role="dialog"
      aria-label="Scan a barcode"
    >
      <div className="relative w-full max-w-md overflow-hidden rounded-3xl ring-1 ring-white/15">
        <video ref={video} className="w-full" muted playsInline />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-10 top-1/2 h-0.5 -translate-y-1/2 animate-pulse rounded-full bg-[#9690f1] shadow-[0_0_16px_#9690f1]"
        />
      </div>
      <p className="text-sm text-white/80">
        {error ?? "Point the camera at the barcode."}
      </p>
      <button
        className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 font-medium text-black"
        onClick={onClose}
      >
        <X className="size-4" /> Close
      </button>
    </div>
  );
}

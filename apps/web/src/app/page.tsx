import Link from "next/link";
import { LiveDemo } from "@/components/landing/live-demo";
import { LiveLedger } from "@/components/landing/live-ledger";
import { GoodsPicture } from "@/components/ui/goods-picture";
import { Logo } from "@/components/ui/kit";
import { cn } from "@/lib/utils";

const RESTOCK = [
  { title: "It notices", body: "Every bill lowers the stock. When toor dal runs low, Munshi asks the wholesaler for a price." },
  { title: "You say haan", body: "One word orders it. Munshi never spends your money without that word." },
  { title: "It arrives", body: "The delivery goes into stock by itself, and you get a message saying what came." },
];

// What the counter sells, as it looks on the shelf.
const SHELF = ["Eggs", "Milk", "Rice", "Tomato", "Maggi", "Tea", "Bread", "Onion", "Oil", "Biscuit", "Soap", "Ghee", "Salt", "Potato", "Butter", "Dal"];

const ALSO = [
  { title: "Bill at the counter", body: "Scan or tap, then UPI, cash or udhaar. It works with a USB scanner or the phone’s camera." },
  { title: "Sell online", body: "Share one link. Orders come to your Telegram and out of the same stock." },
  { title: "Collect udhaar", body: "A UPI link goes to the customer once you approve it, and the khata updates when they pay." },
];

const solid =
  "inline-flex h-12 items-center rounded-xl bg-marigold px-6 text-lg font-semibold text-bahi-deep outline-none transition-[filter,transform] hover:brightness-105 focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-bahi active:scale-[0.98]";
const outline =
  "inline-flex h-12 items-center rounded-xl border border-white/50 px-6 text-lg font-medium text-white outline-none transition-colors hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white active:scale-[0.98]";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col overflow-x-clip bg-surface">
      <section className="bahi-cloth-flat text-white">
        <nav className="mx-auto flex w-full max-w-6xl items-center gap-5 px-5 pt-4 sm:px-8">
          <Link href="/" className="mr-auto flex items-center gap-2.5 text-xl font-semibold">
            <Logo /> Munshi
          </Link>
          <Link href="/login" className="text-white/90 underline-offset-4 hover:underline">
            Sign in
          </Link>
        </nav>
        <div className="mx-auto grid w-full max-w-6xl items-center gap-x-14 gap-y-8 px-5 pt-8 pb-12 sm:px-8 md:grid-cols-[1.1fr_1fr] md:pt-6 md:pb-14">
          <div>
            <h1 className="font-display text-[clamp(2.75rem,5.6vw,4.75rem)] leading-[0.98] font-bold text-balance">Say it. Munshi writes it.</h1>
            <p className="mt-5 max-w-[46ch] text-lg leading-snug text-white/90 sm:text-xl sm:leading-snug">
              The khata, the stock and the supplier orders for an Indian shop, all kept by voice. Speak Kannada, Hindi, Tamil, Bengali or English, the way you’d tell a helper.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/dashboard" className={solid}>
                Open my khata
              </Link>
              <Link href="/shop/rcb-general-stores" className={outline}>
                See a shop’s store
              </Link>
            </div>
          </div>
          <LiveLedger className="max-md:mx-auto md:justify-self-end" />
        </div>
        <div aria-hidden className="h-[3px] bg-[repeating-linear-gradient(90deg,rgb(255_233_200/0.9)_0_14px,transparent_14px_24px)]" />
      </section>

      <section className="mx-auto grid w-full max-w-6xl items-center gap-x-16 gap-y-10 px-5 py-16 sm:px-8 md:grid-cols-[1fr_340px] md:py-20">
        <div>
          <h2 className="font-display text-4xl leading-tight font-bold text-balance">Stock that reorders itself, once you agree</h2>
          <ol className="mt-8 flex flex-col">
            {RESTOCK.map((s, i) => (
              <li key={s.title} className="relative grid grid-cols-[2.5rem_1fr] pb-7 last:pb-0">
                {i < RESTOCK.length - 1 && <span aria-hidden className="absolute top-8 bottom-0 left-[15px] w-0.5 bg-[repeating-linear-gradient(180deg,var(--bahi)_0_8px,transparent_8px_14px)]" />}
                <span className="grid size-8 place-items-center rounded-lg bg-bahi font-bold text-white tabular-nums">{i + 1}</span>
                <span className="pl-2">
                  <span className="block text-xl leading-8 font-semibold">{s.title}</span>
                  <span className="block max-w-[52ch] text-lg leading-snug text-muted">{s.body}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
        <LiveDemo />
      </section>

      <section className="bg-paper py-14">
        <div aria-hidden className="relative [mask-image:linear-gradient(90deg,transparent,black_8%,black_92%,transparent)]">
          <div className="flex w-max animate-marquee gap-10 pr-10">
            {[...SHELF, ...SHELF].map((name, i) => (
              <GoodsPicture key={i} name={name} size={84} className={cn(i % 2 ? "translate-y-2" : "-translate-y-1")} />
            ))}
          </div>
          <div className="mt-1 h-2.5 rounded-sm bg-[#c98a4b]" />
        </div>
        <div className="mx-auto mt-10 grid w-full max-w-6xl gap-x-12 gap-y-8 px-5 sm:px-8 md:grid-cols-3">
          {ALSO.map((a) => (
            <div key={a.title}>
              <h3 className="font-display text-2xl font-bold">{a.title}</h3>
              <p className="mt-1.5 text-lg leading-snug text-muted">{a.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="bahi-cloth-flat text-white">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-6 px-5 py-12 sm:px-8">
          <h2 className="font-display text-4xl leading-tight font-bold text-balance">Your khata is one voice note away.</h2>
          <Link href="/login" className={solid}>
            Start my khata
          </Link>
        </div>
      </section>
    </main>
  );
}

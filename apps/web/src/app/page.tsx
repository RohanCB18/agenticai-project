import Link from "next/link";
import { LiveLedger } from "@/components/landing/live-ledger";
import { OneSentence } from "@/components/landing/one-sentence";
import { ShopDay } from "@/components/landing/shop-day";
import { UnderTheCounter } from "@/components/landing/under-the-counter";
import { GoodsPicture } from "@/components/ui/goods-picture";
import { Logo } from "@/components/ui/kit";
import { cn } from "@/lib/utils";

// What the counter sells, as it looks on the shelf.
const SHELF = ["Eggs", "Milk", "Rice", "Tomato", "Maggi", "Tea", "Bread", "Onion", "Oil", "Biscuit", "Soap", "Ghee", "Salt", "Potato", "Butter", "Dal"];

const solid =
  "inline-flex h-12 items-center rounded-xl bg-marigold px-6 text-lg font-semibold text-bahi-deep outline-none transition-[filter,transform] hover:brightness-105 focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-bahi active:scale-[0.98]";
const outline =
  "inline-flex h-12 items-center rounded-xl border border-white/50 px-6 text-lg font-medium text-white outline-none transition-colors hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white active:scale-[0.98]";
const width = "mx-auto w-full max-w-6xl px-5 sm:px-8";
const heading = "font-display text-4xl leading-[1.05] font-bold text-balance sm:text-5xl";

const Stitch = () => <div aria-hidden className="h-[3px] bg-[repeating-linear-gradient(90deg,rgb(255_233_200/0.9)_0_14px,transparent_14px_24px)]" />;

export default function Home() {
  return (
    <main className="flex flex-1 flex-col bg-surface">
      <section className="bahi-cloth-flat overflow-x-clip text-white">
        <nav className={cn(width, "flex items-center gap-6 pt-4")}>
          <Link href="/" className="mr-auto flex items-center gap-2.5 text-xl font-semibold">
            <Logo /> Munshi
          </Link>
          <a href="#how" className="text-white/90 underline-offset-4 hover:underline max-sm:hidden">
            How it works
          </a>
          <Link href="/login" className="text-white/90 underline-offset-4 hover:underline">
            Sign in
          </Link>
        </nav>
        <div className={cn(width, "grid items-center gap-x-14 gap-y-8 pt-8 pb-12 md:grid-cols-[1.1fr_1fr] md:pt-6 md:pb-14")}>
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
        <Stitch />
      </section>

      <section className="bg-paper py-14 sm:py-16">
        <div className={width}>
          <h2 className={heading}>One sentence. Every book it belongs in.</h2>
          <p className="mt-3 mb-7 max-w-[60ch] text-xl leading-snug text-muted">Pick something a shopkeeper says all day and watch where it goes.</p>
          <OneSentence />
        </div>
      </section>

      <section className="py-14 sm:py-16 lg:pb-0">
        <div className={width}>
          <h2 className={cn(heading, "mb-8 lg:mb-0")}>A day at the shop</h2>
          <ShopDay />
        </div>
      </section>

      <section aria-hidden className="overflow-x-clip bg-paper pt-14">
        <div className="[mask-image:linear-gradient(90deg,transparent,black_8%,black_92%,transparent)]">
          <div className="flex w-max animate-marquee gap-10 pr-10 motion-reduce:animate-none">
            {[...SHELF, ...SHELF].map((name, i) => (
              <GoodsPicture key={i} name={name} size={84} className={cn(i % 2 ? "translate-y-2" : "-translate-y-1")} />
            ))}
          </div>
          <div className="mt-1 h-3 bg-[#c98a4b]" />
        </div>
      </section>

      <section id="how" className="bahi-cloth-flat py-14 text-white sm:py-16">
        <div className={width}>
          <h2 className={heading}>Under the counter</h2>
          <p className="mt-3 mb-6 max-w-[62ch] text-xl leading-snug text-white/90">The AI decides what to do. Plain code does the sums, checks the prices, and waits for the owner’s haan before any money moves.</p>
          <UnderTheCounter />
        </div>
      </section>
      <Stitch />

      <section className="bg-marigold text-bahi-deep">
        <div className={cn(width, "flex flex-wrap items-center justify-between gap-6 py-12")}>
          <h2 className={cn(heading, "max-w-[16ch]")}>Your khata is one voice note away.</h2>
          <Link href="/login" className="inline-flex h-14 items-center rounded-xl bg-bahi px-8 text-xl font-semibold text-white outline-none transition-transform focus-visible:ring-2 focus-visible:ring-bahi-deep focus-visible:ring-offset-2 focus-visible:ring-offset-marigold active:scale-[0.98]">
            Start my khata
          </Link>
        </div>
      </section>
    </main>
  );
}

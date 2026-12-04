import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Mic,
  NotebookPen,
  ScanBarcode,
  ShieldCheck,
  Store,
  Truck,
} from "lucide-react";
import { LiveDemo } from "@/components/landing/live-demo";
import { AuroraHero } from "@/components/ui/aurora-hero";
import { Logo, button } from "@/components/ui/kit";
import { Reveal } from "@/components/ui/motion";
import { Parallax, ScrollProgress, Tilt } from "@/components/ui/motion-plus";
import { cn } from "@/lib/utils";

const FEATURES = [
  {
    icon: <Mic />,
    title: "A khata you speak to",
    body: "“Ramesh ne 450 ka saaman liya.” Munshi writes it down, keeps every balance, and collects udhaar over UPI.",
    className: "md:col-span-2 border-beam",
    sample: [
      "Ramesh ne 450 ka saaman liya",
      "✓ ₹450 udhaar · Ramesh · now owes ₹1,250",
    ],
  },
  {
    icon: <ScanBarcode />,
    title: "Counter billing",
    body: "Scan barcodes, take UPI or cash, and stock goes down by itself.",
  },
  {
    icon: <Store />,
    title: "Your own online store",
    body: "Customers order from their phones. Share one link or a QR code.",
  },
  {
    icon: <Truck />,
    title: "Restocks itself, with your OK",
    body: "When stock runs low, Munshi gets a quote from your wholesaler. One “haan” orders and pays them, and stock comes in on delivery.",
    className: "md:col-span-2",
    sample: [
      "haan",
      "✓ Ordered from Sharma Traders and paid · arriving tomorrow 11 am",
    ],
  },
];

const LANGUAGES = ["ಕನ್ನಡ", "हिन्दी", "தமிழ்", "বাংলা", "English", "Hinglish"];

// What owners actually say, in the languages Munshi hears: the marquee under the hero.
const PHRASES = [
  "Ramesh ne 450 ka saaman liya",
  "ಫಾತಿಮಾ ಎಷ್ಟು ಬಾಕಿ ಇದೆ?",
  "Sharma Traders se poocho ghee kab aayega",
  "முருகன் 200 ரூபாய் கொடுத்தார்",
  "Who owes me money?",
  "আজ কত বিক্রি হল?",
  "Weekend aa raha hai, stock tayyar karo",
  "Maggi naya product hai, 20 packet aaye",
];

const STEPS = [
  {
    icon: <Mic />,
    title: "Say it",
    body: "A voice note on Telegram, or the mic right here, in the language you think in.",
  },
  {
    icon: <NotebookPen />,
    title: "Munshi writes it",
    body: "Udhaar, payments, sales and stock go into the right book, with a receipt you can check.",
  },
  {
    icon: <CheckCircle2 />,
    title: "You say haan",
    body: "Payment links, supplier orders and payouts wait for your OK. Nothing moves money on its own.",
  },
];

export default function Home() {
  return (
    <main className="relative flex flex-1 flex-col overflow-x-clip">
      <ScrollProgress />
      <nav className="absolute inset-x-0 top-0 z-20 mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-5">
        <Link href="/" className="flex items-center gap-2.5">
          <Logo />
          <span className="font-display text-lg font-semibold">Munshi</span>
        </Link>
        <div className="flex items-center gap-2">
          <Link
            href="/login"
            className={button({ variant: "ghost", size: "sm" })}
          >
            Sign in
          </Link>
          <Link href="/dashboard" className={button({ size: "sm" })}>
            Open my khata
          </Link>
        </div>
      </nav>

      <AuroraHero
        badge="Now for supermarkets: one “haan” restocks and pays the supplier"
        title="Your shop's accountant,"
        highlight="in your language."
        description="Tell Munshi who took what on credit, what came in, and what to reorder. It keeps the khata, collects udhaar over UPI, and pays suppliers, but only after you say haan."
        primary="Open my khata"
        primaryHref="/dashboard"
        secondary="Talk to Munshi"
        secondaryHref="/chat"
      >
        <ul
          className="mt-10 flex animate-rise flex-wrap justify-center gap-2 [animation-delay:320ms]"
          aria-label="Languages Munshi speaks"
        >
          {LANGUAGES.map((l, i) => (
            <li
              key={l}
              className="animate-pop rounded-full border border-line bg-surface/50 px-3 py-1 text-sm text-muted backdrop-blur transition-colors hover:border-accent/50 hover:text-accent"
              style={{ animationDelay: `${420 + i * 70}ms` }}
            >
              {l}
            </li>
          ))}
        </ul>
      </AuroraHero>

      <section
        aria-label="Things owners say to Munshi"
        className="relative -mt-6 mb-20 py-3 [mask-image:linear-gradient(90deg,transparent,black_12%,black_88%,transparent)]"
      >
        <div className="flex w-max animate-marquee gap-3 hover:[animation-play-state:paused]">
          {[...PHRASES, ...PHRASES].map((p, i) => (
            <span
              key={i}
              aria-hidden={i >= PHRASES.length}
              className="flex items-center gap-2 rounded-2xl border border-line bg-surface px-4 py-2.5 text-sm whitespace-nowrap shadow-card"
            >
              <Mic className="size-3.5 text-accent" />
              {p}
            </span>
          ))}
        </div>
      </section>

      <section className="mx-auto grid w-full max-w-6xl items-center gap-14 px-6 pb-24 md:grid-cols-2">
        <Reveal>
          <p className="text-xs font-semibold tracking-[0.14em] text-accent uppercase">
            See it work
          </p>
          <h2 className="mt-2 font-display text-4xl font-semibold tracking-tight text-balance">
            Talk the way you talk to your helper.
          </h2>
          <p className="mt-3 text-lg text-muted">
            No forms, no menus. Munshi understands Hinglish, Kannada, Tamil and
            Bengali, answers in your language, and shows a receipt for
            everything it saves.
          </p>
          <ol className="mt-8 flex flex-col gap-5">
            {STEPS.map((s, i) => (
              <Reveal key={s.title} delay={0.1 + i * 0.12}>
                <li className="flex gap-4">
                  <span className="relative grid size-11 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent [&_svg]:size-5">
                    {s.icon}
                    <span className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full bg-accent text-[11px] font-bold text-on-accent">
                      {i + 1}
                    </span>
                  </span>
                  <span>
                    <span className="block font-semibold">{s.title}</span>
                    <span className="text-muted">{s.body}</span>
                  </span>
                </li>
              </Reveal>
            ))}
          </ol>
        </Reveal>
        <Reveal delay={0.15}>
          <Parallax offset={40}>
            <Tilt className="rounded-[2.5rem]" max={7} glare={false}>
              <LiveDemo />
            </Tilt>
          </Parallax>
        </Reveal>
      </section>

      <section className="mx-auto w-full max-w-6xl px-6 pb-8">
        <Reveal>
          <p className="text-center text-xs font-semibold tracking-[0.14em] text-accent uppercase">
            One back office
          </p>
          <h2 className="mx-auto mt-2 max-w-2xl text-center font-display text-4xl font-semibold tracking-tight text-balance">
            From the khata to the supplier, by voice.
          </h2>
        </Reveal>
      </section>

      <section className="mx-auto grid w-full max-w-6xl gap-4 px-6 pb-24 md:grid-cols-3">
        {FEATURES.map((f, i) => (
          <Reveal
            key={f.title}
            delay={i * 0.08}
            className={
              f.className?.includes("col-span-2") ? "md:col-span-2" : undefined
            }
          >
            <Tilt className="h-full rounded-3xl" max={6}>
              <article
                className={cn(
                  "spotlight group relative h-full overflow-hidden rounded-3xl border border-line bg-surface p-6 shadow-card transition-[box-shadow,transform] duration-300 hover:-translate-y-1 hover:shadow-lift",
                  f.className?.replace("md:col-span-2", ""),
                )}
              >
                <div
                  aria-hidden
                  className="pointer-events-none absolute -top-24 -right-24 size-56 rounded-full bg-accent/10 blur-3xl transition-transform duration-500 group-hover:scale-150"
                />
                <span className="relative grid size-11 place-items-center rounded-2xl bg-accent-soft text-accent transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6 [&_svg]:size-5">
                  {f.icon}
                </span>
                <h3 className="relative mt-4 font-display text-xl font-semibold">
                  {f.title}
                </h3>
                <p className="relative mt-1.5 text-muted">{f.body}</p>
                {f.sample && (
                  <div className="relative mt-5 flex flex-col gap-2 text-sm">
                    <p className="self-end rounded-2xl rounded-br-md bg-accent px-3.5 py-2 text-on-accent transition-transform duration-300 group-hover:-translate-x-1">
                      {f.sample[0]}
                    </p>
                    <p className="self-start rounded-2xl rounded-bl-md border border-line bg-paper px-3.5 py-2 transition-transform duration-300 group-hover:translate-x-1">
                      {f.sample[1]}
                    </p>
                  </div>
                )}
              </article>
            </Tilt>
          </Reveal>
        ))}
      </section>

      <section className="mx-auto w-full max-w-6xl px-6 pb-24">
        <Reveal>
          <div className="relative overflow-hidden rounded-3xl bg-[#14121f] px-8 py-12 text-white sm:px-12">
            <div
              aria-hidden
              className="pointer-events-none absolute -top-32 -left-20 size-96 animate-float rounded-full bg-[#6b5fca]/50 blur-3xl"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute -right-20 -bottom-40 size-96 animate-float rounded-full bg-[#4393e1]/35 blur-3xl [animation-delay:-3s]"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)] [background-image:linear-gradient(to_right,rgb(255_255_255/0.05)_1px,transparent_1px),linear-gradient(to_bottom,rgb(255_255_255/0.05)_1px,transparent_1px)] [background-size:44px_44px]"
            />
            <div className="relative flex flex-wrap items-center justify-between gap-8">
              <div className="max-w-xl">
                <p className="flex items-center gap-2 text-sm font-medium text-white/70">
                  <ShieldCheck className="size-4" /> Nothing moves money without
                  your “haan”
                </p>
                <h2 className="mt-3 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
                  Open your books in a minute.
                </h2>
                <p className="mt-3 text-white/70">
                  Connect Telegram and send voice notes from the counter, or
                  talk to Munshi right here in the browser.
                </p>
              </div>
              <Link
                href="/login"
                className="shine group inline-flex h-12 items-center gap-2 rounded-full bg-white px-6 font-medium text-[#14121f] transition-transform hover:-translate-y-0.5 active:scale-[0.97]"
              >
                <BookOpen className="size-4" /> Start my khata{" "}
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
              </Link>
            </div>
          </div>
        </Reveal>
      </section>

      <footer className="border-t border-line py-8 text-center text-sm text-muted">
        ಮುನ್ಷಿ · मुंशी · Munshi, a voice-first back office for Indian shops
      </footer>
    </main>
  );
}

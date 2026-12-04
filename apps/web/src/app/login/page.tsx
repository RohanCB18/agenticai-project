import Link from "next/link";
import { Suspense } from "react";
import { Check } from "lucide-react";
import { Logo } from "@/components/ui/kit";
import { AuthForm } from "./auth-form";

const POINTS = ["Keeps the khata from your voice notes", "Collects udhaar over UPI", "Pays suppliers only after your “haan”"];

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="grid flex-1 lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden overflow-hidden bg-[#14121f] p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div aria-hidden className="pointer-events-none absolute -top-40 -left-24 size-[32rem] rounded-full bg-[#6b5fca]/50 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -right-32 bottom-0 size-[28rem] rounded-full bg-[#4393e1]/30 blur-3xl" />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)] [background-image:linear-gradient(to_right,rgb(255_255_255/0.06)_1px,transparent_1px),linear-gradient(to_bottom,rgb(255_255_255/0.06)_1px,transparent_1px)] [background-size:48px_48px]"
        />
        <Link href="/" className="relative flex items-center gap-2.5">
          <Logo />
          <span className="font-display text-lg font-semibold">Munshi</span>
        </Link>
        <div className="relative max-w-md">
          <p className="text-sm text-white/60">ಮುನ್ಷಿ · मुंशी · Munshi</p>
          <h1 className="mt-3 font-display text-5xl leading-[1.05] font-semibold tracking-tight">Your shop&apos;s books, kept by voice.</h1>
          <ul className="mt-8 flex flex-col gap-3">
            {POINTS.map((p) => (
              <li key={p} className="flex items-center gap-3 text-white/80">
                <span className="grid size-6 place-items-center rounded-full bg-white/10">
                  <Check className="size-3.5" />
                </span>
                {p}
              </li>
            ))}
          </ul>
        </div>
        <figure className="relative max-w-md rounded-2xl border border-white/10 bg-white/5 p-5 backdrop-blur">
          <blockquote className="text-white/90">&ldquo;Fatima ne 1,200 diye, baaki kitna hai?&rdquo;</blockquote>
          <figcaption className="mt-2 text-sm text-white/50">Munshi: ✓ ₹1,200 received · Fatima now owes ₹300</figcaption>
        </figure>
      </section>

      <section className="flex items-center justify-center bg-ledger px-4 py-16">
        <div className="flex w-full max-w-sm animate-rise flex-col gap-8">
          <div className="flex flex-col gap-2">
            <Link href="/" className="mb-4 flex items-center gap-2.5 lg:hidden">
              <Logo />
              <span className="font-display text-lg font-semibold">Munshi</span>
            </Link>
            <h2 className="font-display text-3xl font-semibold tracking-tight">Welcome back</h2>
            <p className="text-muted">Sign in to open your khata.</p>
          </div>
          <Suspense fallback={<AuthForm />}>
            <FormWithNext searchParams={searchParams} />
          </Suspense>
        </div>
      </section>
    </main>
  );
}

async function FormWithNext({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const { next, error } = await searchParams;
  return <AuthForm next={typeof next === "string" ? next : undefined} initialError={typeof error === "string" ? error.slice(0, 200) : undefined} />;
}

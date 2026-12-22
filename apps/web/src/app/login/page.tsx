import Link from "next/link";
import { Suspense } from "react";
import { LiveLedger } from "@/components/landing/live-ledger";
import { Logo } from "@/components/ui/kit";
import { AuthForm } from "./auth-form";

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="grid flex-1 lg:grid-cols-2">
      <section className="bahi-cloth-flat hidden flex-col gap-8 px-10 py-8 text-white lg:flex">
        <Link href="/" className="flex items-center gap-2.5 text-xl font-semibold">
          <Logo /> Munshi
        </Link>
        <div className="m-auto w-full max-w-[460px]">
          <LiveLedger />
          <h1 className="mt-8 font-display text-3xl leading-tight font-bold text-balance">Say it. Munshi writes it.</h1>
        </div>
      </section>

      <section className="flex items-center justify-center bg-surface px-4 py-8">
        <div className="flex w-full max-w-sm flex-col gap-6">
          <div className="flex flex-col gap-2">
            <Link href="/" className="mb-4 flex items-center gap-2.5 lg:hidden">
              <Logo />
              <span className="font-display text-lg font-semibold">Munshi</span>
            </Link>
            <h2 className="font-display text-3xl font-semibold ">Welcome back</h2>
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

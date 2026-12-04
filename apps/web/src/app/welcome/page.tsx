import { connection } from "next/server";
import { Suspense } from "react";
import { Logo } from "@/components/ui/kit";
import { getCurrentMerchant } from "@/lib/auth";
import { WelcomeForm } from "./welcome-form";

// First stop after signing up with Google, GitHub or an emailed code: they never asked for the shop.

export default function WelcomePage({ searchParams }: PageProps<"/welcome">) {
  return (
    <main className="flex flex-1 items-center justify-center bg-ledger px-4 py-16">
      <div className="flex w-full max-w-sm animate-rise flex-col gap-8">
        <div className="flex flex-col gap-2">
          <Logo className="mb-3" />
          <h1 className="font-display text-3xl font-semibold tracking-tight">Welcome to Munshi</h1>
          <p className="text-muted">Tell Munshi about your shop. You can change this later.</p>
        </div>
        <Suspense fallback={<p className="text-muted">Opening your account…</p>}>
          <Form searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}

async function Form({ searchParams }: { searchParams: PageProps<"/welcome">["searchParams"] }) {
  await connection();
  const [merchant, { next }] = await Promise.all([getCurrentMerchant(), searchParams]);
  return (
    <WelcomeForm
      next={typeof next === "string" ? next : ""}
      shopName={merchant.shopName === "My Shop" ? "" : merchant.shopName}
      ownerName={merchant.ownerName ?? ""}
      language={merchant.preferredLanguage}
    />
  );
}

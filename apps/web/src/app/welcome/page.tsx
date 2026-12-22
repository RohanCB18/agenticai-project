import { connection } from "next/server";
import { Suspense } from "react";
import { getCurrentMerchant } from "@/lib/auth";
import { WelcomeForm } from "./welcome-form";

// First stop after signing up with Google, GitHub or an emailed code: they never asked for the shop.

export default function WelcomePage({ searchParams }: PageProps<"/welcome">) {
  return (
    <main className="flex flex-1 bg-surface">
      <Suspense fallback={<p className="m-auto text-muted">Opening your account…</p>}>
        <Form searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Form({ searchParams }: { searchParams: PageProps<"/welcome">["searchParams"] }) {
  await connection();
  const [merchant, { next }] = await Promise.all([getCurrentMerchant(), searchParams]);
  // "/dashboard" is only where sign-in sends everyone: the owner picks their own start instead.
  const wanted = typeof next === "string" && next !== "/dashboard" ? next : "";
  return (
    <WelcomeForm
      next={wanted}
      shopName={merchant.shopName === "My Shop" ? "" : merchant.shopName}
      ownerName={merchant.ownerName ?? ""}
      language={merchant.preferredLanguage}
    />
  );
}

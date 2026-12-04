import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Check, Link2, ShieldAlert } from "lucide-react";
import { Alert, Card, Logo, button } from "@/components/ui/kit";
import { getCurrentMerchant } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { decide } from "./actions";

// Supabase Auth sends the owner here when an MCP host (Claude, ChatGPT, an IDE) asks to use
// their khata. Signed-out owners are sent to /login first and come back here.

export default function ConsentPage({ searchParams }: PageProps<"/oauth/consent">) {
  return (
    <main className="flex flex-1 items-center justify-center bg-ledger px-4 py-16">
      <div className="flex w-full max-w-md animate-rise flex-col gap-6">
        <Suspense fallback={<p className="text-muted">Checking the request…</p>}>
          <Consent searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}

const CAN_DO = [
  "See who owes you, your sales and your stock",
  "Record udhaar, payments, sales and stock changes",
  "Send a customer a UPI payment link when you ask it to",
];

async function Consent({ searchParams }: { searchParams: PageProps<"/oauth/consent">["searchParams"] }) {
  await connection();
  const { authorization_id: id, failed } = await searchParams;
  if (typeof id !== "string" || !id) return <Problem text="This link is missing its request. Start connecting again from the app you were using." />;

  const merchant = await getCurrentMerchant();
  const supabase = await createClient();
  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(id);
  if (error || !data) return <Problem text="This request has expired or was already answered. Start connecting again from the app you were using." />;
  // Already allowed before: Supabase hands back the redirect straight away.
  if (!("authorization_id" in data)) redirect(data.redirect_url);

  const app = data.client.name || "An app";
  return (
    <>
      <div className="flex items-center justify-center gap-3">
        <span className="grid size-12 place-items-center rounded-2xl border border-line bg-surface font-display text-lg font-semibold shadow-card">{[...app][0]?.toUpperCase()}</span>
        <span className="flex items-center gap-1 text-muted">
          <span className="size-1 rounded-full bg-current" />
          <Link2 className="size-4" />
          <span className="size-1 rounded-full bg-current" />
        </span>
        <Logo className="size-12 rounded-2xl" />
      </div>
      <div className="flex flex-col gap-2 text-center">
        <p className="text-xs font-semibold tracking-[0.14em] text-accent uppercase">Connect to Munshi</p>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-balance">
          {app} wants to use the khata of {merchant.shopName}
        </h1>
        {data.client.uri ? <p className="text-sm break-all text-muted">{data.client.uri}</p> : null}
      </div>
      <Card className="p-5">
        <p className="mb-3 text-sm text-muted">If you allow it, {app} can:</p>
        <ul className="flex flex-col gap-2.5">
          {CAN_DO.map((line) => (
            <li key={line} className="flex items-start gap-2.5">
              <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-success-soft text-success">
                <Check className="size-3" />
              </span>
              {line}
            </li>
          ))}
        </ul>
        <p className="mt-4 border-t border-line pt-3 text-sm text-muted">
          Signed in as {data.user.email}. You can disconnect it any time from {app}.
        </p>
      </Card>
      {failed ? <Alert>That didn&apos;t go through. Please try again.</Alert> : null}
      <form action={decide} className="flex gap-3">
        <input type="hidden" name="authorization_id" value={data.authorization_id} />
        <button name="decision" value="deny" className={button({ variant: "secondary", size: "lg", className: "flex-1 rounded-xl" })}>
          Don&apos;t allow
        </button>
        <button name="decision" value="allow" className={button({ size: "lg", className: "flex-1 rounded-xl" })}>
          Allow
        </button>
      </form>
    </>
  );
}

function Problem({ text }: { text: string }) {
  return (
    <Card className="flex flex-col items-center gap-3 p-8 text-center">
      <span className="grid size-12 place-items-center rounded-2xl bg-danger-soft text-danger">
        <ShieldAlert className="size-6" />
      </span>
      <h1 className="font-display text-2xl font-semibold">Can&apos;t connect</h1>
      <p className="text-muted">{text}</p>
    </Card>
  );
}

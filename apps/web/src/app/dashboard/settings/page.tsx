import { headers } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";
import { Code2, KeyRound, ShieldCheck } from "lucide-react";
import { Badge, Card, CardHeader, EmptyState, Loading, PageHeader, button } from "@/components/ui/kit";
import { Stagger, StaggerItem } from "@/components/ui/motion";
import { getCurrentMerchant } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { revokeApiToken } from "./actions";
import { TokenForm } from "./token-form";

export default function SettingsPage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-4 py-8 sm:px-8 sm:py-10">
      <Suspense fallback={<Loading>Opening your settings…</Loading>}>
        <Settings />
      </Suspense>
    </main>
  );
}

const PROVIDER_LABEL: Record<string, string> = { email: "Email (password or link)", google: "Google", github: "GitHub" };
const date = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));

type TokenRow = { id: string; name: string; hint: string; scopes: string[]; created_at: string; expires_at: string | null; last_used_at: string | null; revoked_at: string | null };

function tokenStatus(t: TokenRow): { label: string; tone: "success" | "warn" | "danger" | "neutral" } {
  if (t.revoked_at) return { label: "Revoked", tone: "neutral" };
  if (t.expires_at && new Date(t.expires_at) <= new Date()) return { label: "Expired", tone: "danger" };
  return { label: "Active", tone: "success" };
}

async function Settings() {
  await connection();
  const merchant = await getCurrentMerchant();
  const supabase = await createClient();
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const origin = `${h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https")}://${host}`;

  const [{ data: user }, { data: identities }, { data: tokens }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.auth.getUserIdentities(),
    supabase.from("api_tokens").select("id, name, hint, scopes, created_at, expires_at, last_used_at, revoked_at").order("created_at", { ascending: false }),
  ]);
  const list = (tokens ?? []) as TokenRow[];

  return (
    <>
      <PageHeader eyebrow="Settings" title={merchant.shopName} description="How you sign in, and the keys other apps use to read your shop." />

      <Card className="animate-rise [animation-delay:80ms]">
        <CardHeader icon={<ShieldCheck />} title="Sign-in methods" description={user.user?.email ? `Signed in as ${user.user.email}` : undefined} />
        <ul className="flex flex-wrap gap-2 border-t border-line px-5 py-4">
          {(identities?.identities ?? []).map((i) => (
            <li key={i.identity_id}>
              <Badge tone="accent" dot>
                {PROVIDER_LABEL[i.provider] ?? i.provider}
              </Badge>
            </li>
          ))}
        </ul>
        <p className="border-t border-line px-5 py-3 text-sm text-muted">
          Google or GitHub with the same email as this account opens this same shop. Or skip the password: choose “Email link” when signing in, and Munshi emails you a link that signs you in.
        </p>
      </Card>

      <Card className="animate-rise [animation-delay:160ms]">
        <CardHeader icon={<KeyRound />} title="API tokens" description="Let a script or another app read your khata, stock and shop details. Tokens can only read, never change anything." />
        <div className="border-t border-line px-5 py-5">
          <TokenForm origin={origin} />
        </div>
        {list.length > 0 ? (
          <Stagger as="ul" className="divide-y divide-line border-t border-line">
            {list.map((t) => {
              const status = tokenStatus(t);
              return (
                <StaggerItem as="li" key={t.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 font-medium">
                      {t.name}
                      <Badge tone={status.tone}>{status.label}</Badge>
                    </p>
                    <p className="mt-0.5 text-sm text-muted">
                      <span className="font-mono">…{t.hint}</span> · made {date(t.created_at)} · {t.expires_at ? `expires ${date(t.expires_at)}` : "never expires"} ·{" "}
                      {t.last_used_at ? `last used ${date(t.last_used_at)}` : "not used yet"}
                    </p>
                  </div>
                  {status.label === "Active" && (
                    <form action={revokeApiToken}>
                      <input type="hidden" name="id" value={t.id} />
                      <button type="submit" className={button({ variant: "ghost", size: "sm", className: "text-danger hover:bg-danger-soft hover:text-danger" })}>
                        Revoke
                      </button>
                    </form>
                  )}
                </StaggerItem>
              );
            })}
          </Stagger>
        ) : (
          <div className="border-t border-line p-5">
            <EmptyState icon={<KeyRound />} title="No tokens yet">
              Make one above when an app or script needs to read your shop.
            </EmptyState>
          </div>
        )}
      </Card>

      <Card className="animate-rise [animation-delay:240ms]">
        <CardHeader icon={<Code2 />} title="What a token can read" description={`Send it as Authorization: Bearer <token> to ${origin}`} />
        <ul className="divide-y divide-line border-t border-line font-mono text-sm">
          {[
            ["GET /api/v1/me", "Your shop's name and language"],
            ["GET /api/v1/balances", "Who owes you, and how much (add ?all=1 for everyone)"],
            ["GET /api/v1/products", "Stock, prices and GST (add ?low=1 for items running low)"],
          ].map(([path, what]) => (
            <li key={path} className="flex flex-wrap justify-between gap-2 px-5 py-3">
              <span className="text-accent">{path}</span>
              <span className="font-sans text-muted">{what}</span>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}

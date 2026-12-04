import type { SupabaseClient } from "@supabase/supabase-js";

/** Only same-site relative paths, so a sign-in link can't send the owner to another site. */
export function safeNext(value: unknown, fallback = "/dashboard") {
  const next = typeof value === "string" ? value : "";
  return next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : fallback;
}

/**
 * Where to go once signed in. Google, GitHub and emailed-code sign-ups never gave a shop name,
 * so they stop at the welcome page first.
 */
export async function afterSignIn(supabase: SupabaseClient, next: unknown) {
  const target = safeNext(next);
  const { data } = await supabase.auth.getUser();
  const shopName = data.user?.user_metadata?.shop_name;
  if (typeof shopName === "string" && shopName.trim()) return target;
  return `/welcome?next=${encodeURIComponent(target)}`;
}

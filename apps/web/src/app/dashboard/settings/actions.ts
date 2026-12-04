"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { apiTokenSecret, signApiToken, tokenHint } from "@/lib/api-tokens";
import { getCurrentMerchant } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export type TokenState = { error?: string; token?: string; name?: string };

const NewToken = z.object({
  name: z.string().trim().min(1, "Give the token a name, like “Tally sync”.").max(60, "Keep the name under 60 characters."),
  expires: z.enum(["30", "90", "365", "never"]),
});

const DAY = 24 * 60 * 60 * 1000;

/** Makes a read-only API token. The token itself is shown once and never stored. */
export async function createApiToken(_: TokenState, formData: FormData): Promise<TokenState> {
  const parsed = NewToken.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const secret = apiTokenSecret();
  if (!secret) return { error: "API tokens aren't switched on yet: API_TOKEN_SECRET is missing on the server." };

  const merchant = await getCurrentMerchant();
  const now = new Date();
  const expiresAt = parsed.data.expires === "never" ? null : new Date(now.getTime() + Number(parsed.data.expires) * DAY);
  const id = randomUUID();
  const token = signApiToken({ tokenId: id, merchantId: merchant.id, scopes: ["read"], expiresAt, now }, secret);

  const supabase = await createClient();
  const { error } = await supabase.from("api_tokens").insert({
    id,
    merchant_id: merchant.id,
    name: parsed.data.name,
    hint: tokenHint(token),
    scopes: ["read"],
    expires_at: expiresAt?.toISOString() ?? null,
  });
  if (error) return { error: `Couldn't save the token: ${error.message}` };

  revalidatePath("/dashboard/settings");
  return { token, name: parsed.data.name };
}

export async function revokeApiToken(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  if (!z.uuid().safeParse(id).success) return;
  await getCurrentMerchant();
  const supabase = await createClient();
  // RLS limits this to the owner's own tokens.
  await supabase.from("api_tokens").update({ revoked_at: new Date().toISOString() }).eq("id", id).is("revoked_at", null);
  revalidatePath("/dashboard/settings");
}

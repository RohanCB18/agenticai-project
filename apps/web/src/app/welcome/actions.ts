"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { safeNext } from "@/lib/auth-redirect";
import { getCurrentMerchant } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export type WelcomeState = { error?: string };

const Shop = z.object({
  shopName: z.string().trim().min(1, "Enter your shop's name.").max(120),
  ownerName: z.string().trim().max(120).optional(),
  preferredLanguage: z.enum(["kn", "hi", "ta", "bn", "en"]),
});

/** Names the shop for an owner who signed up with Google, GitHub or an emailed code. */
export async function saveShop(_: WelcomeState, formData: FormData): Promise<WelcomeState> {
  const parsed = Shop.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const { shopName, ownerName, preferredLanguage } = parsed.data;

  const merchant = await getCurrentMerchant();
  const supabase = await createClient();
  const { error } = await supabase
    .from("merchants")
    .update({ shop_name: shopName, owner_name: ownerName || null, preferred_language: preferredLanguage })
    .eq("id", merchant.id);
  if (error) return { error: `Couldn't save your shop: ${error.message}` };

  // Marks the account as set up, so sign-in stops showing this page.
  const { error: metaError } = await supabase.auth.updateUser({ data: { shop_name: shopName, preferred_language: preferredLanguage } });
  if (metaError) return { error: `Saved, but couldn't finish setting up: ${metaError.message}` };

  redirect(safeNext(formData.get("next")));
}

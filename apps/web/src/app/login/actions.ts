"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { afterSignIn, safeNext } from "@/lib/auth-redirect";
import { createClient } from "@/lib/supabase/server";

export type AuthState = { error?: string; codeSentTo?: string };

const Credentials = z.object({
  email: z.email("Enter a valid email address."),
  password: z.string().min(8, "Password must be at least 8 characters."),
});

const SignUp = Credentials.extend({
  shopName: z.string().trim().min(1, "Enter your shop's name.").max(120),
  preferredLanguage: z.enum(["kn", "hi", "ta", "bn", "en"]),
});

const Email = z.object({ email: z.email("Enter a valid email address.") });
const Code = Email.extend({ code: z.string().trim().regex(/^\d{6,10}$/, "Enter the code from the email: only digits.") });

/**
 * This site's own address, for the links providers and emails send the owner back to. Supabase
 * only follows redirect URLs on its allow-list, so a forged Host header can't send anyone elsewhere.
 */
async function siteOrigin() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const local = host?.startsWith("localhost") || host?.startsWith("127.");
  const proto = h.get("x-forwarded-proto") ?? (local ? "http" : "https");
  return `${proto}://${host}`;
}

async function callbackUrl(next: FormDataEntryValue | null) {
  return `${await siteOrigin()}/auth/callback?next=${encodeURIComponent(safeNext(next))}`;
}

export async function signIn(_: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = Credentials.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { error: "That email and password don't match. Check them and try again." };

  redirect(safeNext(formData.get("next")));
}

export async function signUp(_: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = SignUp.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };

  const { email, password, shopName, preferredLanguage } = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { shop_name: shopName, preferred_language: preferredLanguage } },
  });
  if (error) return { error: error.message };

  redirect("/dashboard");
}

/** Google or GitHub: off to the provider, which sends the owner back to /auth/callback. */
export async function signInWithProvider(formData: FormData) {
  const provider = formData.get("provider");
  if (provider !== "google" && provider !== "github") redirect("/login");

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo: await callbackUrl(formData.get("next")) },
  });
  if (error || !data.url) {
    const name = provider === "google" ? "Google" : "GitHub";
    redirect(`/login?error=${encodeURIComponent(`${name} sign-in isn't switched on yet.`)}`);
  }
  redirect(data.url);
}

/** Emails a one-time code (and a sign-in link). Makes the account if the email is new. */
export async function sendEmailCode(_: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = Email.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: { shouldCreateUser: true, emailRedirectTo: await callbackUrl(formData.get("next")) },
  });
  if (error) {
    if (error.status === 429) return { error: "Too many codes were sent. Wait a minute and try again." };
    return { error: `Couldn't send the code: ${error.message}` };
  }
  return { codeSentTo: parsed.data.email };
}

export async function verifyEmailCode(_: AuthState, formData: FormData): Promise<AuthState> {
  const email = String(formData.get("email") ?? "");
  const parsed = Code.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message, codeSentTo: email };

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ email: parsed.data.email, token: parsed.data.code, type: "email" });
  if (error) return { error: "That code is wrong or has expired. Check the latest email, or send a new code.", codeSentTo: email };

  redirect(await afterSignIn(supabase, formData.get("next")));
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

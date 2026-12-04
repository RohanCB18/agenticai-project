import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { afterSignIn } from "@/lib/auth-redirect";
import { createClient } from "@/lib/supabase/server";

const TYPES: EmailOtpType[] = ["email", "magiclink", "signup", "recovery", "invite", "email_change"];

// For an email template that links here with {{ .TokenHash }}: unlike /auth/callback this works
// even when the link is opened in a different browser or on another phone.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const next = searchParams.get("next");

  if (tokenHash && type && TYPES.includes(type)) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    if (!error) return NextResponse.redirect(new URL(await afterSignIn(supabase, next), origin));
  }

  const login = new URL("/login", origin);
  login.searchParams.set("error", "That sign-in link has expired or was already used. Ask for a new code.");
  return NextResponse.redirect(login);
}

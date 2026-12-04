import { NextResponse, type NextRequest } from "next/server";
import { afterSignIn } from "@/lib/auth-redirect";
import { createClient } from "@/lib/supabase/server";

// Google, GitHub and the emailed sign-in link all come back here with a one-time code (PKCE).
// Swapping it for a session sets the login cookie; the code verifier cookie set when sign-in
// started proves this is the same browser.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const next = searchParams.get("next");

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(await afterSignIn(supabase, next), origin));
    console.error("[munshi] sign-in callback failed:", error.message);
  }

  // The provider said no (the owner cancelled), or the link was old or opened in another browser.
  const reason = searchParams.get("error_description") ?? "That sign-in didn't finish. Try again.";
  const login = new URL("/login", origin);
  login.searchParams.set("error", reason.slice(0, 200));
  if (next) login.searchParams.set("next", next);
  return NextResponse.redirect(login);
}

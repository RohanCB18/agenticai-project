import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { type ApiCaller, authenticateApiToken } from "@/lib/api-tokens";
import { createAdminClient } from "@/lib/supabase/admin";

// The public, read-only Munshi API at /api/v1, for scripts and other apps holding an API token.
// No browser session here, so queries use the admin client and every one filters by the
// token's merchant: never read without .eq("merchant_id", caller.merchantId).

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization",
  "Access-Control-Expose-Headers": "WWW-Authenticate",
};

type Handler = (args: { caller: ApiCaller; db: SupabaseClient; url: URL }) => Promise<unknown>;

export function apiRoute(handler: Handler) {
  return async (request: Request) => {
    const auth = await authenticateApiToken(request, { db: createAdminClient });
    const response = auth.ok ? await run(handler, auth.caller, request) : auth.response;
    const headers = new Headers(response.headers);
    for (const [key, value] of Object.entries(CORS)) headers.set(key, value);
    headers.set("Cache-Control", "no-store");
    return new Response(response.body, { status: response.status, headers });
  };
}

async function run(handler: Handler, caller: ApiCaller, request: Request) {
  try {
    return Response.json(await handler({ caller, db: createAdminClient(), url: new URL(request.url) }));
  } catch (error) {
    console.error("[munshi] api v1 failed:", error instanceof Error ? error.message : error);
    return Response.json({ error: "Something went wrong reading your shop. Try again." }, { status: 500 });
  }
}

export const preflight = () => new Response(null, { status: 204, headers: CORS });

/** Throws on a database error, so the route answers 500 rather than an empty list. */
export function rows<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data as T;
}

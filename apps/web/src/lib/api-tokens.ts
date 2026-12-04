import { createHmac, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

// API access tokens: JWTs (HS256) that Munshi signs with API_TOKEN_SECRET, so scripts and other
// apps can read a shop's data with `Authorization: Bearer <token>`. The signature proves Munshi
// made the token; the api_tokens row (jti = row id) lets the owner revoke it at any time.

export const API_TOKEN_ISSUER = "munshi";
export const API_TOKEN_AUDIENCE = "munshi-api";
export const API_SCOPES = ["read"] as const;
export type ApiScope = (typeof API_SCOPES)[number];

export type ApiTokenClaims = {
  iss: typeof API_TOKEN_ISSUER;
  aud: typeof API_TOKEN_AUDIENCE;
  /** The merchant (shop) the token reads. */
  sub: string;
  /** The api_tokens row. */
  jti: string;
  scope: string;
  iat: number;
  exp?: number;
};

const b64url = (input: Buffer | string) => Buffer.from(input).toString("base64url");
const HEADER = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));

/** The secret, or null when it is missing or too short to be safe. */
export function apiTokenSecret(env: Record<string, string | undefined> = process.env) {
  const secret = env.API_TOKEN_SECRET;
  return secret && secret.length >= 32 ? secret : null;
}

const sign = (data: string, secret: string) => createHmac("sha256", secret).update(data).digest();

export function signApiToken(
  { tokenId, merchantId, scopes, expiresAt, now = new Date() }: { tokenId: string; merchantId: string; scopes: readonly ApiScope[]; expiresAt?: Date | null; now?: Date },
  secret: string,
) {
  const claims: ApiTokenClaims = {
    iss: API_TOKEN_ISSUER,
    aud: API_TOKEN_AUDIENCE,
    sub: merchantId,
    jti: tokenId,
    scope: scopes.join(" "),
    iat: Math.floor(now.getTime() / 1000),
    ...(expiresAt ? { exp: Math.floor(expiresAt.getTime() / 1000) } : {}),
  };
  const body = `${HEADER}.${b64url(JSON.stringify(claims))}`;
  return `${body}.${b64url(sign(body, secret))}`;
}

/** Checks the signature, algorithm, issuer, audience and expiry. Returns the claims, or null. */
export function verifyApiToken(token: string, secret: string, now = new Date()): ApiTokenClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts as [string, string, string];

  const expected = sign(`${header}.${payload}`, secret);
  const given = Buffer.from(signature, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;

  try {
    // Only HS256: never trust the header to pick the algorithm ("none", or a public-key one).
    const head = JSON.parse(Buffer.from(header, "base64url").toString("utf8")) as { alg?: string };
    if (head.alg !== "HS256") return null;
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Partial<ApiTokenClaims>;
    if (claims.iss !== API_TOKEN_ISSUER || claims.aud !== API_TOKEN_AUDIENCE) return null;
    if (typeof claims.sub !== "string" || typeof claims.jti !== "string" || typeof claims.scope !== "string") return null;
    if (claims.exp !== undefined && (typeof claims.exp !== "number" || claims.exp * 1000 <= now.getTime())) return null;
    return claims as ApiTokenClaims;
  } catch {
    return null;
  }
}

/** The last characters of a token, shown in settings so the owner can tell tokens apart. */
export const tokenHint = (token: string) => token.slice(-6);

export type ApiCaller = { merchantId: string; tokenId: string; scopes: ApiScope[] };
export type ApiAuthResult = { ok: true; caller: ApiCaller } | { ok: false; response: Response };

function refuse(status: 401 | 403 | 503, message: string, error?: "invalid_token" | "insufficient_scope") {
  const challenge = [`Bearer realm="${API_TOKEN_AUDIENCE}"`, error ? `error="${error}"` : null].filter(Boolean).join(", ");
  return { ok: false as const, response: Response.json({ error: message }, { status, headers: status === 503 ? {} : { "WWW-Authenticate": challenge } }) };
}

/**
 * The caller behind `Authorization: Bearer <api token>`: signature first (cheap, no database),
 * then the row, so a revoked or expired token stops working at once.
 */
export async function authenticateApiToken(
  request: Request,
  { db, scope = "read", env = process.env, now = new Date() }: { db: () => SupabaseClient; scope?: ApiScope; env?: Record<string, string | undefined>; now?: Date },
): Promise<ApiAuthResult> {
  const secret = apiTokenSecret(env);
  if (!secret) return refuse(503, "API tokens aren't switched on for this Munshi yet.");

  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return refuse(401, "Send an API token: Authorization: Bearer <token>. Make one in Munshi under Settings.");

  const claims = verifyApiToken(token, secret, now);
  if (!claims) return refuse(401, "This API token isn't valid or has expired.", "invalid_token");

  const admin = db();
  const { data: row } = await admin
    .from("api_tokens")
    .select("id, merchant_id, scopes, expires_at, revoked_at, last_used_at")
    .eq("id", claims.jti)
    .eq("merchant_id", claims.sub)
    .maybeSingle();
  if (!row || row.revoked_at || (row.expires_at && new Date(row.expires_at) <= now)) {
    return refuse(401, "This API token was revoked or has expired.", "invalid_token");
  }
  const scopes = (row.scopes as string[]).filter((s): s is ApiScope => (API_SCOPES as readonly string[]).includes(s));
  if (!scopes.includes(scope)) return refuse(403, `This API token can't ${scope}.`, "insufficient_scope");

  // At most once a minute, so a busy script doesn't write on every call.
  if (!row.last_used_at || now.getTime() - new Date(row.last_used_at).getTime() > 60_000) {
    await admin.from("api_tokens").update({ last_used_at: now.toISOString() }).eq("id", row.id);
  }
  return { ok: true, caller: { merchantId: claims.sub, tokenId: claims.jti, scopes } };
}

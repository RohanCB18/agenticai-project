import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { apiTokenSecret, authenticateApiToken, signApiToken, verifyApiToken } from "./api-tokens";

const SECRET = "s".repeat(40);
const NOW = new Date("2026-12-04T10:00:00Z");
const TOKEN_ID = "6f1c2c4e-1b55-4d8a-9a52-6b0c7c2f9b11";
const SHOP = "0d9a6b0e-8a3f-4a3e-bf55-1f2a3b4c5d6e";
const DAY = 86_400_000;

const make = (over: Partial<Parameters<typeof signApiToken>[0]> = {}) =>
  signApiToken({ tokenId: TOKEN_ID, merchantId: SHOP, scopes: ["read"], expiresAt: new Date(NOW.getTime() + DAY), now: NOW, ...over }, SECRET);

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");

describe("signApiToken / verifyApiToken", () => {
  it("round-trips the shop, token id and scope", () => {
    const claims = verifyApiToken(make(), SECRET, NOW);
    expect(claims).toMatchObject({ iss: "munshi", aud: "munshi-api", sub: SHOP, jti: TOKEN_ID, scope: "read" });
  });

  it("refuses a token signed with another secret", () => {
    expect(verifyApiToken(make(), "x".repeat(40), NOW)).toBeNull();
  });

  it("refuses a token whose claims were changed", () => {
    const [h, , s] = make().split(".");
    const forged = `${h}.${b64({ iss: "munshi", aud: "munshi-api", sub: "someone-else", jti: TOKEN_ID, scope: "read", iat: 1 })}.${s}`;
    expect(verifyApiToken(forged, SECRET, NOW)).toBeNull();
  });

  it("refuses alg none", () => {
    const [, p] = make().split(".");
    expect(verifyApiToken(`${b64({ alg: "none", typ: "JWT" })}.${p}.`, SECRET, NOW)).toBeNull();
  });

  it("refuses an expired token and accepts one with no expiry", () => {
    expect(verifyApiToken(make(), SECRET, new Date(NOW.getTime() + 2 * DAY))).toBeNull();
    expect(verifyApiToken(make({ expiresAt: null }), SECRET, new Date(NOW.getTime() + 999 * DAY))).not.toBeNull();
  });

  it("refuses garbage", () => {
    for (const t of ["", "abc", "a.b", "a.b.c.d", "eyJ.eyJ.sig"]) expect(verifyApiToken(t, SECRET, NOW)).toBeNull();
  });
});

describe("apiTokenSecret", () => {
  it("needs at least 32 characters", () => {
    expect(apiTokenSecret({ API_TOKEN_SECRET: "short" })).toBeNull();
    expect(apiTokenSecret({})).toBeNull();
    expect(apiTokenSecret({ API_TOKEN_SECRET: SECRET })).toBe(SECRET);
  });
});

type Row = { id: string; merchant_id: string; scopes: string[]; expires_at: string | null; revoked_at: string | null; last_used_at: string | null };

function fakeDb(row: Row | null) {
  const update = vi.fn(() => ({ eq: vi.fn(async () => ({ error: null })) }));
  const filters: Record<string, string> = {};
  const select = {
    eq(col: string, val: string) {
      filters[col] = val;
      return select;
    },
    async maybeSingle() {
      const match = row && row.id === filters.id && row.merchant_id === filters.merchant_id;
      return { data: match ? row : null, error: null };
    },
  };
  const db = { from: () => ({ select: () => select, update }) } as unknown as SupabaseClient;
  return { db: () => db, update };
}

const request = (token?: string) => new Request("https://munshi.test/api/v1/me", { headers: token ? { authorization: `Bearer ${token}` } : {} });
const env = { API_TOKEN_SECRET: SECRET };
const active: Row = { id: TOKEN_ID, merchant_id: SHOP, scopes: ["read"], expires_at: null, revoked_at: null, last_used_at: null };

describe("authenticateApiToken", () => {
  it("lets a live token in and notes when it was used", async () => {
    const { db, update } = fakeDb(active);
    const result = await authenticateApiToken(request(make()), { db, env, now: NOW });
    expect(result).toEqual({ ok: true, caller: { merchantId: SHOP, tokenId: TOKEN_ID, scopes: ["read"] } });
    expect(update).toHaveBeenCalledWith({ last_used_at: NOW.toISOString() });
  });

  it("answers 503 when the server has no secret", async () => {
    const result = await authenticateApiToken(request(make()), { db: fakeDb(active).db, env: {}, now: NOW });
    expect(!result.ok && result.response.status).toBe(503);
  });

  it("answers 401 with a challenge when there is no token", async () => {
    const result = await authenticateApiToken(request(), { db: fakeDb(active).db, env, now: NOW });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(401);
      expect(result.response.headers.get("www-authenticate")).toBe('Bearer realm="munshi-api"');
    }
  });

  it("refuses a revoked token even though its signature is good", async () => {
    const result = await authenticateApiToken(request(make()), { db: fakeDb({ ...active, revoked_at: NOW.toISOString() }).db, env, now: NOW });
    expect(!result.ok && result.response.status).toBe(401);
  });

  it("refuses a token whose row is gone or belongs to another shop", async () => {
    expect((await authenticateApiToken(request(make()), { db: fakeDb(null).db, env, now: NOW })).ok).toBe(false);
    expect((await authenticateApiToken(request(make()), { db: fakeDb({ ...active, merchant_id: "other" }).db, env, now: NOW })).ok).toBe(false);
  });

  it("doesn't touch the database for a forged token", async () => {
    const db = vi.fn();
    const result = await authenticateApiToken(request("eyJhbGciOiJub25lIn0.e30."), { db, env, now: NOW });
    expect(!result.ok && result.response.status).toBe(401);
    expect(db).not.toHaveBeenCalled();
  });

  it("skips the last-used write when it was written a moment ago", async () => {
    const { db, update } = fakeDb({ ...active, last_used_at: new Date(NOW.getTime() - 5_000).toISOString() });
    expect((await authenticateApiToken(request(make()), { db, env, now: NOW })).ok).toBe(true);
    expect(update).not.toHaveBeenCalled();
  });
});

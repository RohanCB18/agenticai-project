import { apiRoute, preflight, rows } from "@/lib/api-v1";

/** GET /api/v1/me: the shop this token belongs to. */
export const GET = apiRoute(async ({ caller, db }) => {
  const shop = rows(
    await db.from("merchants").select("id, shop_name, owner_name, preferred_language, created_at").eq("id", caller.merchantId).single(),
  ) as { id: string; shop_name: string; owner_name: string | null; preferred_language: string; created_at: string };
  return {
    shop: { id: shop.id, name: shop.shop_name, ownerName: shop.owner_name, language: shop.preferred_language, createdAt: shop.created_at },
    token: { id: caller.tokenId, scopes: caller.scopes },
  };
});

export const OPTIONS = preflight;

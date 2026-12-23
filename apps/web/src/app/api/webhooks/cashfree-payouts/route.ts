import { after } from "next/server";
import { payoutDelivery, payoutsConfigured, refusedShape } from "@/lib/cashfree-payouts";
import { notifyOwner } from "@/lib/payments";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkTransfer, payoutNotice, settlePayout } from "@/lib/supplier-payouts";

/**
 * Cashfree Payouts webhooks (version V2). When a supplier payment lands, fails or is sent back,
 * record it (the ledger entry is written once, however often Cashfree retries) and tell the owner.
 * Munshi also checks transfers itself, so a webhook that never comes changes nothing but timing.
 */
export async function POST(request: Request) {
  if (!payoutsConfigured()) return new Response("Cashfree Payouts not configured", { status: 503 });

  const raw = await request.text();
  const delivery = payoutDelivery(raw, request.headers.get("x-webhook-timestamp"), request.headers.get("x-webhook-signature"));
  // Answer 200 to everything that isn't a transfer update (low balance alerts, the dashboard's test
  // event) so Cashfree doesn't count it as a failed delivery and switch the webhook off.
  // Logged, so a webhook that never comes (or is refused) shows up in the logs.
  console.info(`[munshi] payouts webhook: ${delivery.kind === "event" ? `${delivery.event.transferId} ${delivery.event.status} (${delivery.event.statusCode ?? "-"})` : delivery.kind}`);
  if (delivery.kind === "ignore") return Response.json({ ignored: true });
  const db = createAdminClient();
  if (delivery.kind === "unverified") {
    // If Cashfree can't be asked right now this fails, and Cashfree sends the update again later.
    if (await checkTransfer(db, delivery.transferId)) return Response.json({ ok: true });
    console.warn(`[munshi] payouts webhook refused: ${refusedShape(raw, request.headers)}`);
    return new Response("Invalid signature", { status: 401 });
  }

  const { event } = delivery;
  const settled = await settlePayout(db, event);
  if (!settled) return Response.json({ ignored: "unknown transfer" });

  const notice = settled.changed ? payoutNotice(settled, event, "payouts") : null;
  if (notice) after(() => notifyOwner(db, settled.merchant_id, notice));
  return Response.json({ ok: true });
}

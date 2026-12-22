import { describe, expect, it } from "vitest";
import { createA2ASupplier } from "./supplier";

// The wholesaler supplies any item, over real A2A: ANY_ITEM_LIVE=1 with WHOLESALER_URL pointing at
// services/distributor under uvicorn (127.0.0.1:8102). The order is only signed there; nothing is saved.

const url = process.env.WHOLESALER_URL ?? "http://127.0.0.1:8102";

describe.skipIf(process.env.ANY_ITEM_LIVE !== "1")("goods outside the wholesaler's price list", () => {
  it("are quoted, ordered and tracked like the rest", { timeout: 60_000 }, async () => {
    const supplier = createA2ASupplier(url);
    const quote = await supplier.quote(
      [
        { name: "Rice", quantity: 100, unit: "kg", retailPricePaise: 6200 },
        { name: "Colgate Toothpaste", quantity: 10, unit: "piece", retailPricePaise: 10500 },
        { name: "Parle G", quantity: 4, unit: "box", retailPricePaise: 1000 },
      ],
      "RCB general stores",
    );
    expect(quote.unavailable).toEqual([]);
    expect(quote.lines).toMatchObject([
      { item: "Sona Masoori Rice", quantity: 100, amount: "₹5,200" },
      { item: "Colgate Toothpaste", quantity: 10, unit: "piece", amount: "₹890" },
      { item: "Parle G", quantity: 4, unit: "box" },
    ]);
    const orderedAt = new Date().toISOString();
    const order = await supplier.order(quote.quoteId!);
    expect(order.lines).toHaveLength(3);
    expect(await supplier.delivery!({ orderId: order.orderId, quoteId: quote.quoteId!, orderedAt })).toMatchObject({ status: "on_the_way" });
  });
});

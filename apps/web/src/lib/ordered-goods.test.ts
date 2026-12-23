import { describe, expect, it } from "vitest";
import { orderedGoods } from "./ordered-goods";

describe("orderedGoods", () => {
  it("names each item with its quantity", () => {
    expect(orderedGoods([{ item: "Sona Masoori Rice", quantity: 100, unit: "kg", amount: "₹5,200" }, { item: "Besan", quantity: 10, unit: "kg" }])).toBe("Sona Masoori Rice 100 kg, Besan 10 kg");
  });

  it("is empty for an order saved without readable lines", () => {
    for (const lines of [null, undefined, "", {}, [], [null, { quantity: 3 }]]) expect(orderedGoods(lines)).toBe("");
  });
});

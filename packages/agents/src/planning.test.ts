import { describe, expect, it } from "vitest";
import { planItems, planStock } from "./planning";
import type { Product } from "./store";

const product = (id: string, name: string, unit: string, stockQty: number, reorderLevel = 10): Product => ({ id, name, aliases: [], unit, stockQty, reorderLevel, pricePaise: null });

const maggi = product("maggi", "Maggi Noodles", "packet", 30);
const rice = product("rice", "Sona Masoori Rice", "kg", 40);
const salt = product("salt", "Tata Salt", "kg", 50);
const ghee = product("ghee", "Amul Ghee", "ltr", 4, 5);

describe("planning stock for the coming days", () => {
  it("orders what won't last, from how fast it sells, soonest to run out first", () => {
    // Last 7 days: 70 Maggi (10/day), 21 kg rice (3/day), no salt, no ghee.
    const sold = new Map([["maggi", 70], ["rice", 21]]);
    const plan = planStock([rice, maggi, salt, ghee], sold, 3);
    expect(plan.map((l) => [l.product.id, l.order])).toEqual([
      ["ghee", 1], // not selling, but already below its alert level: topped up to it
      ["maggi", 16], // 10/day x 3 days x 1.2 = 36, + alert 10 = 46, 30 on the shelf
    ]);
    // Rice: 3/day x 3 x 1.2 = 10.8 + 10 = 20.8, and 40 kg on the shelf: lasts. Salt isn't selling.
    expect(plan[1]!.why).toBe("sold 10 packet/day last 7 days, 30 left; 3 days need about 36, plus alert 10");
  });

  it("plans for longer goals, and orders weighed goods in half kilos", () => {
    const sold = new Map([["rice", 21]]);
    const [line] = planStock([product("rice", "Rice", "kg", 20)], sold, 7);
    expect(line!.order).toBe(15.5); // 3 x 7 x 1.2 = 25.2 + 10 = 35.2 - 20 = 15.2 → 15.5
    expect(planItems([line!])).toEqual([{ name: "Rice", quantity: 15.5, unit: "kg" }]);
  });

  it("is empty when everything lasts", () => {
    expect(planStock([salt, rice], new Map([["rice", 7]]), 3)).toEqual([]);
  });
});

/** What an order's saved lines say was bought: "Sona Masoori Rice 100 kg, Besan 10 kg". Empty when nothing readable was saved. */
export function orderedGoods(lines: unknown): string {
  if (!Array.isArray(lines)) return "";
  return lines
    .flatMap((line: { item?: unknown; quantity?: unknown; unit?: unknown } | null) =>
      typeof line?.item === "string" && line.item.trim() ? [[line.item.trim(), line.quantity, line.unit].filter((v) => typeof v === "number" || (typeof v === "string" && v)).join(" ")] : [],
    )
    .join(", ");
}

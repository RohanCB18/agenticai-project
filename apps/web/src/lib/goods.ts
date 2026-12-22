import { aisleOf } from "@/lib/shop";

// A picture for each kind of goods, from its name. The pictures are Microsoft's Fluent 3D emoji
// (MIT licence, https://github.com/microsoft/fluentui-emoji), kept in public/goods.

// Where a closer picture exists than the store's emoji: loose flours in a bowl, ghee in a pot.
const CLOSER: [RegExp, string][] = [
  [/\b(ghee|tuppa|honey)\b/, "honey"],
  [/\b(besan|rava|sooji|suji|maida)\b/, "bowl"],
  [/\b(surf|detergent|ariel|tide|rin)\b/, "bucket"],
  [/\b(peanut|groundnut|kadle ?kai)/, "peanuts"],
];

const BY_EMOJI: Record<string, string> = {
  "🧈": "butter", "🥛": "milk", "🧀": "cheese", "🍞": "bread", "🥚": "egg", "🧅": "onion", "🥔": "potato", "🍅": "tomato", "🍌": "banana",
  "🍎": "apple", "🍋": "lemon", "🥬": "greens", "🍚": "rice", "🌾": "wheat", "🫘": "beans", "🍬": "sugar", "🧂": "salt", "🫗": "oil",
  "🌶️": "chilli", "🍜": "noodles", "🍪": "biscuit", "🥨": "pretzel", "🍫": "chocolate", "🍵": "tea", "☕": "coffee", "🧃": "juice",
  "🥤": "cola", "💧": "water", "🧽": "sponge", "🧼": "soap", "🪥": "toothbrush", "🧴": "lotion", "🛒": "cart",
};

export type Goods = { picture: string; aisle: string };

export function goodsOf(name: string, aliases: string[] = []): Goods {
  const { aisle, emoji } = aisleOf(name, aliases);
  const text = [name, ...aliases].join(" ").toLowerCase();
  const closer = CLOSER.find(([pattern]) => pattern.test(text))?.[1];
  return { picture: `/goods/${closer ?? BY_EMOJI[emoji] ?? "cart"}.webp`, aisle };
}

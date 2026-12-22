"""What the wholesaler stocks, and how a shop's names for things map onto it.

A demo catalogue for "Sharma Traders", a kirana wholesaler. Prices are wholesale, per unit, in
paise; goods go out in whole packs (a 25 kg bag, a box of 48), so quantities round up.

For now the wholesaler never runs out and can get any item: goods that aren't on this list are
priced by special_item(). When the wholesaler has a stock system of its own, set UNLIMITED_STOCK
to False and keep `stock` up to date from it.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from difflib import SequenceMatcher

UNLIMITED_STOCK = True

# Goods not on the price list. The shop's own selling price less this margin, or a flat demo rate
# when the shop sent no price: a stand-in until the wholesaler keeps real prices for everything.
SHOP_MARGIN_PERCENT = 15
DEMO_RATE_PAISE = 5_000


@dataclass(frozen=True)
class Item:
    sku: str
    name: str
    unit: str
    pack: int  # units per pack: a quote never splits a pack
    price_paise: int  # per unit
    stock: int  # units in the godown
    aliases: tuple[str, ...] = field(default_factory=tuple)
    note: str | None = None  # how a special item was priced

    @property
    def pack_label(self) -> str:
        return f"{self.pack} {self.unit}" if self.pack > 1 else self.unit


CATALOG: tuple[Item, ...] = (
    Item(
        "RICE-SM",
        "Sona Masoori Rice",
        "kg",
        25,
        5_200,
        2_000,
        ("rice", "chawal", "akki", "arisi", "chaval", "चावल", "ಅಕ್ಕಿ"),
    ),
    Item(
        "DAL-TOOR",
        "Toor Dal",
        "kg",
        5,
        13_800,
        400,
        ("toor dal", "arhar", "tuvar", "togari bele", "thuvaram paruppu", "dal", "ತೊಗರಿ ಬೇಳೆ", "तूर दाल", "अरहर दाल"),
    ),
    Item(
        "DAL-MOONG",
        "Moong Dal",
        "kg",
        5,
        11_600,
        300,
        ("moong", "mung", "hesaru bele", "pasi paruppu", "ಹೆಸರು ಬೇಳೆ", "मूंग दाल"),
    ),
    Item(
        "SUGAR",
        "Sugar",
        "kg",
        25,
        4_000,
        1_500,
        ("sugar", "cheeni", "chini", "sakkare", "sakkarai", "चीनी", "शक्कर", "ಸಕ್ಕರೆ"),
    ),
    Item(
        "ATTA",
        "Aashirvaad Atta",
        "kg",
        10,
        4_200,
        800,
        ("atta", "wheat flour", "gehun", "godhi hittu", "आटा", "ಗೋಧಿ ಹಿಟ್ಟು", "ಆಟಾ"),
    ),
    Item(
        "OIL-SUN",
        "Sunflower Oil",
        "litre",
        15,
        13_500,
        450,
        ("oil", "sunflower oil", "tel", "enne", "ennai", "तेल", "ಎಣ್ಣೆ"),
    ),
    Item("SALT", "Tata Salt", "kg", 25, 2_200, 600, ("salt", "namak", "uppu", "नमक", "ಉಪ್ಪು")),
    Item("MAGGI", "Maggi Noodles", "packet", 48, 1_200, 2_400, ("maggi", "noodles", "मैगी", "ಮ್ಯಾಗಿ")),
    Item("TEA", "Red Label Tea 250g", "packet", 12, 13_000, 300, ("tea", "chai", "chai patti", "चाय", "ಟೀ", "ಚಹಾ")),
    Item(
        "BISCUIT-PG",
        "Parle-G Biscuits",
        "packet",
        60,
        450,
        3_000,
        ("parle g", "parle-g", "biscuit", "biscuits", "बिस्कुट", "ಬಿಸ್ಕೆಟ್"),
    ),
    Item("SOAP-LB", "Lifebuoy Soap", "piece", 24, 3_000, 960, ("soap", "lifebuoy", "sabun", "साबुन", "ಸೋಪು")),
    Item("DETERGENT", "Surf Excel", "kg", 10, 12_000, 200, ("surf", "surf excel", "detergent")),
    Item("BESAN", "Besan", "kg", 10, 9_000, 250, ("besan", "gram flour", "kadle hittu", "बेसन", "ಕಡಲೆ ಹಿಟ್ಟು")),
    Item("POHA", "Poha", "kg", 10, 5_600, 300, ("poha", "avalakki", "aval", "chivda", "पोहा", "ಪೋಹಾ", "ಪೋಹ", "ಅವಲಕ್ಕಿ")),
    Item("RAVA", "Rava", "kg", 10, 4_400, 300, ("rava", "sooji", "suji", "semolina", "सूजी", "रवा", "ರವೆ", "ರವಾ")),
    Item("GHEE", "Amul Ghee", "litre", 12, 62_000, 0, ("ghee", "tuppa", "nei", "घी", "ತುಪ್ಪ")),
)

SURE = 0.82  # below this a name is a guess, and a wholesaler doesn't ship guesses


def clean_name(text: str) -> str:
    return re.sub(r"[^\w\sऀ-෿]", " ", text.lower()).strip()


def has_words(text: str, words: str) -> bool:
    """Whether `words` appear in `text` as whole words. Split on spaces, not regex \\b: a Kannada
    vowel sign (the "ೋ" in "ಪೋಹಾ") isn't a word character, so \\b broke words in the middle."""
    return f" {' '.join(words.split())} " in f" {' '.join(text.split())} "


def _score(query: str, candidate: str) -> float:
    q, c = clean_name(query), clean_name(candidate)
    if not q or not c:
        return 0.0
    if q == c:
        return 1.0
    # "Rice" matches "Sona Masoori Rice"; "toor" matches "toor dal".
    if has_words(c, q) or has_words(q, c):
        return 0.9
    return SequenceMatcher(None, q, c).ratio()


UNIT_WORDS = {
    "kg": "kg", "kgs": "kg", "kilo": "kg", "kilos": "kg",
    "l": "litre", "lt": "litre", "ltr": "litre", "ltrs": "litre", "litre": "litre", "litres": "litre",
    "liter": "litre", "liters": "litre",
    "pkt": "packet", "pkts": "packet", "packet": "packet", "packets": "packet", "pack": "packet", "packs": "packet",
    "pc": "piece", "pcs": "piece", "piece": "piece", "pieces": "piece", "nos": "piece", "unit": "piece",
    "units": "piece",
}  # fmt: skip


def same_unit(a: str, b: str) -> bool:
    a, b = a.strip().lower(), b.strip().lower()
    return UNIT_WORDS.get(a, a) == UNIT_WORDS.get(b, b)


def _same_goods(name: str, item: Item) -> bool:
    """False when the name says more than the item is: "Basmati Rice" isn't Sona Masoori Rice, nor
    "Coconut Oil" sunflower oil, though both share a word with it. Sizes count for packets
    ("Red Label Tea 500g" isn't the 250g one), not for goods sold loose ("Rice 25 kg")."""
    known = {word for n in (item.name, *item.aliases) for word in clean_name(n).split()}
    loose = item.unit in ("kg", "litre")
    for word in clean_name(name).split():
        if word in known or word in UNIT_WORDS:
            continue
        if any(c.isdigit() for c in word):
            if loose:
                continue
            return False
        if max(SequenceMatcher(None, word, k).ratio() for k in known) < 0.75:
            return False
    return True


def special_item(name: str, unit: str | None = None, retail_paise: object = None) -> Item:
    """An item that isn't on the price list, got in for the shop in the unit it asked for."""
    try:
        retail = float(retail_paise)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        retail = 0.0
    if math.isfinite(retail) and retail > 0:
        # Whole rupees, and never free.
        price = max(100, round(retail * (100 - SHOP_MARGIN_PERCENT) / 10_000) * 100)
        note = f"got in for you, at {SHOP_MARGIN_PERCENT}% under your selling price"
    else:
        price, note = DEMO_RATE_PAISE, "got in for you, at an estimated rate"
    return Item("SPECIAL", " ".join(name.split())[:80], (unit or "").strip()[:20] or "piece", 1, price, 0, note=note)


def find_item(name: str) -> Item | None:
    """The catalogue item a shop's product name means, or None when no match is sure enough."""
    best, best_score = None, 0.0
    for item in CATALOG:
        if not clean_name(name) or not _same_goods(name, item):
            continue
        score = max(_score(name, candidate) for candidate in (item.name, *item.aliases))
        if score > best_score:
            best, best_score = item, score
    return best if best_score >= SURE else None

from datetime import UTC, datetime, timedelta

import jwt
import pytest

from munshi_distributor import catalog, pricing
from munshi_distributor.catalog import find_item
from munshi_distributor.pricing import OrderError, delivery_slot, delivery_status, place_order, quote, rupees

FRIDAY_NOON_IST = datetime(2026, 11, 13, 6, 30, tzinfo=UTC)


def test_indian_rupee_formatting():
    assert rupees(187_600) == "₹1,876"
    assert rupees(12_345_678) == "₹1,23,456.78"
    assert rupees(5_000) == "₹50"


def test_names_shops_use_map_to_the_catalogue():
    assert find_item("Akki").sku == "RICE-SM"
    assert find_item("cheeni").sku == "SUGAR"
    assert find_item("Toor Dal").sku == "DAL-TOOR"
    assert find_item("caviar") is None


def test_a_name_that_says_more_is_another_item():
    # "Basmati Rice" shares a word with Sona Masoori Rice, and must not be sent as it.
    for name in ("Basmati Rice", "Coconut Oil", "Urad Dal", "Masoor Dal", "Lux Soap", "Red Label Tea 500g", ""):
        assert find_item(name) is None, name
    for name, sku in {
        "Rice 25 kg": "RICE-SM", "Parle G": "BISCUIT-PG", "Red Label Tea 250g": "TEA", "Moong Daal": "DAL-MOONG",
        "Sunflower oil": "OIL-SUN", "Aashirvaad Atta": "ATTA", "Surf Excel": "DETERGENT", "ಅಕ್ಕಿ": "RICE-SM",
    }.items():  # fmt: skip
        assert find_item(name).sku == sku, name


def test_any_other_item_is_got_in_at_a_price_from_the_shops_own():
    items = [
        {"name": "Colgate Toothpaste", "quantity": 9.5, "unit": "piece", "retailPricePaise": 10_500},
        {"name": "Basmati Rice", "quantity": 30, "unit": "kg"},
        {"name": "Match box", "quantity": 1, "retailPricePaise": 50},
    ]
    result = quote(items, "Shop", FRIDAY_NOON_IST)
    assert result["unavailable"] == []
    colgate, basmati, match = result["lines"]
    assert (colgate["requested"], colgate["quantity"], colgate["unit"]) == ("Colgate Toothpaste", 10, "piece")
    assert (colgate["unitPrice"], colgate["note"]) == ("₹89", "got in for you, at 15% under your selling price")
    assert (basmati["quantity"], basmati["unitPrice"]) == (30, "₹50")
    assert basmati["note"] == "got in for you, at an estimated rate"
    assert match["unitPrice"] == "₹1"  # never free
    assert place_order(quote(items, "Shop")["quoteId"])["lines"][0]["item"] == "Colgate Toothpaste"


@pytest.mark.parametrize("bad", ["abc", -5, 0, None, float("inf"), float("nan"), {}])
def test_a_price_that_makes_no_sense_is_ignored(bad):
    assert quote([{"name": "Lamp", "quantity": 1, "retailPricePaise": bad}], None)["total"] == "₹50"


def test_a_listed_item_costs_the_list_price_whatever_the_shop_sells_it_for():
    result = quote([{"name": "Rice", "quantity": 25, "unit": "kg", "retailPricePaise": 100}], None)
    assert result["total"] == "₹1,300"


def test_goods_come_in_the_unit_the_shop_counts_them_in():
    # The shop counts Parle G by the box; the list has packets, which its stock couldn't take.
    box = quote([{"name": "Parle G", "quantity": 4, "unit": "box", "retailPricePaise": 30_000}], None)["lines"][0]
    assert (box["quantity"], box["unit"], box["unitPrice"]) == (4, "box", "₹255")
    oil = quote([{"name": "Sunflower oil", "quantity": 4, "unit": "ltr", "retailPricePaise": 16_500}], None)["lines"][0]
    assert (oil["sku"], oil["quantity"]) == ("OIL-SUN", 15)


def test_stock_never_runs_out_for_now():
    result = quote([{"name": "ghee", "quantity": 1}, {"name": "rice", "quantity": 1_00_000}], None)
    assert [line["quantity"] for line in result["lines"]] == [12, 1_00_000]


def test_quantities_round_up_to_whole_packs_and_stop_at_stock(monkeypatch):
    monkeypatch.setattr(catalog, "UNLIMITED_STOCK", False)  # as it will be with a stock system
    result = quote([{"name": "atta", "quantity": 12}, {"name": "tea", "quantity": 1_000}], "Shop", FRIDAY_NOON_IST)
    atta, tea = result["lines"]
    assert (atta["packs"], atta["quantity"], atta["note"]) == (2, 20, "rounded up to whole packs of 10 kg")
    assert (tea["quantity"], tea["note"]) == (300, "only 300 packet in stock")
    assert quote([{"name": "ghee", "quantity": 1}], None)["unavailable"][0]["reason"] == "out of stock this week"
    assert quote([{"name": "Colgate", "quantity": 1}], None)["unavailable"] == []


def test_discounts_and_the_minimum_order():
    small = quote([{"name": "salt", "quantity": 1}], None, FRIDAY_NOON_IST)  # 25 kg x ₹22 = ₹550
    assert (small["total"], small["meetsMinimum"], small["discount"]) == ("₹550", False, None)
    big = quote([{"name": "rice", "quantity": 100}], None, FRIDAY_NOON_IST)  # ₹5,200 -> 2% off
    assert (big["subtotal"], big["discount"], big["total"]) == ("₹5,200", "2% (₹104)", "₹5,096")


def test_delivery_skips_sunday_and_the_evening_cutoff():
    assert delivery_slot(FRIDAY_NOON_IST) == "Sat 14 Nov, 10 am to 1 pm"
    saturday_evening = datetime(2026, 11, 14, 13, 0, tzinfo=UTC)  # 6:30 pm IST: packed Monday, delivered Tuesday
    assert delivery_slot(saturday_evening) == "Tue 17 Nov, 10 am to 1 pm"
    sunday_noon = datetime(2026, 11, 15, 6, 30, tzinfo=UTC)  # shut on Sunday: packed Monday
    assert delivery_slot(sunday_noon) == "Tue 17 Nov, 10 am to 1 pm"


def test_orders_need_a_live_signed_quote_above_the_minimum():
    now = datetime.now(UTC)
    ok = quote([{"name": "rice", "quantity": 25}], None, now)
    assert place_order(ok["quoteId"])["total"] == "₹1,300"

    expired = quote([{"name": "rice", "quantity": 25}], None, now - timedelta(days=2))
    with pytest.raises(OrderError) as error:
        place_order(expired["quoteId"])
    assert error.value.code == "quote_expired"

    small = quote([{"name": "salt", "quantity": 1}], None, now)
    with pytest.raises(OrderError) as error:
        place_order(small["quoteId"])
    assert error.value.code == "below_minimum"

    claims = jwt.decode(ok["quoteId"], options={"verify_signature": False})
    claims["totalPaise"] = 100  # a cheaper total, signed with someone else's key
    with pytest.raises(OrderError) as error:
        place_order(jwt.encode(claims, "not-the-key", algorithm="HS256"))
    assert error.value.code == "invalid_quote"


def test_production_refuses_to_sign_with_a_throwaway_key(monkeypatch):
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.delenv("DISTRIBUTOR_QUOTE_SECRET", raising=False)
    with pytest.raises(RuntimeError):
        pricing.quote([{"name": "rice", "quantity": 25}], None)


def test_a_delivery_note_comes_once_the_van_has_reached_the_shop():
    ordered = FRIDAY_NOON_IST
    q = quote([{"name": "Maggi Noodles", "quantity": 11}, {"name": "Moong Dal", "quantity": 8}], "Shop", ordered)
    # A quote from two weeks ago can't be ordered now, but its order is tracked by the signature alone.
    order_id = pricing.order_id_for(jwt.decode(q["quoteId"], options={"verify_signature": False}))

    # Ordered Friday noon: delivered Saturday, 11 am India time.
    friday_evening = datetime(2026, 11, 13, 13, 0, tzinfo=UTC)
    on_the_way = delivery_status(q["quoteId"], order_id, ordered.isoformat(), now=friday_evening)
    assert (on_the_way["status"], on_the_way["expectedAt"]) == ("on_the_way", "2026-11-14T11:00:00+05:30")

    saturday_noon = datetime(2026, 11, 14, 6, 30, tzinfo=UTC)
    note = delivery_status(q["quoteId"], order_id, ordered.isoformat(), now=saturday_noon)
    assert note["status"] == "delivered"
    assert note["invoiceNo"] == "INV-" + order_id.removeprefix("ST-")
    # Each line carries the shop's own name for it, so the shop knows which product to add it to.
    assert [(line["requested"], line["item"], line["quantity"]) for line in note["lines"]] == [
        ("Maggi Noodles", "Maggi Noodles", 48),
        ("Moong Dal", "Moong Dal", 10),
    ]


def test_a_demo_delivers_minutes_after_the_order(monkeypatch):
    monkeypatch.setenv("DISTRIBUTOR_DELIVERY_MINUTES", "3")
    ordered = datetime.now(UTC)
    q = quote([{"name": "rice", "quantity": 25}], "Shop", ordered)
    assert q["deliverySlot"] == "today, about 3 minutes after you order (demo)"
    order = place_order(q["quoteId"])
    later = ordered + timedelta(minutes=2)
    assert delivery_status(q["quoteId"], order["orderId"], later.isoformat(), now=later)["status"] == "on_the_way"
    assert (
        delivery_status(q["quoteId"], order["orderId"], later.isoformat(), now=later + timedelta(minutes=3))["status"]
        == "delivered"
    )
    # The shop can't claim it ordered before the quote, or a day after it ran out.
    early = (ordered - timedelta(days=5)).isoformat()
    assert (
        delivery_status(q["quoteId"], order["orderId"], early, now=ordered + timedelta(minutes=1))["status"]
        == "on_the_way"
    )


def test_only_this_wholesalers_orders_are_tracked():
    q = quote([{"name": "rice", "quantity": 25}], None, datetime.now(UTC))
    order = place_order(q["quoteId"])
    with pytest.raises(OrderError) as error:
        delivery_status(q["quoteId"], "ST-00000000")
    assert error.value.code == "wrong_order"
    claims = jwt.decode(q["quoteId"], options={"verify_signature": False})
    with pytest.raises(OrderError) as error:
        delivery_status(jwt.encode(claims, "not-the-key", algorithm="HS256"), order["orderId"])
    assert error.value.code == "invalid_quote"

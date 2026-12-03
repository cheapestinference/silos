# Hidden fail-to-pass tests: locations, lots, pick order, issue/adjust over lots, available.
import unittest

from depot.errors import DepotError
from depot.models import empty_store
from depot.service import Depot


def code_of(fn, *args, **kwargs):
    try:
        fn(*args, **kwargs)
    except DepotError as e:
        return e.code
    return None


def depot():
    d = Depot(empty_store())
    d.add_item("SOAP-1", "Hand soap")
    d.add_item("TAPE-50", "Packing tape", unit="roll", reorder_point=6)
    d.add_location("SHOP", "Shop floor")
    return d


class LocationsLotsTest(unittest.TestCase):
    def test_H01_new_store_has_main_location(self):
        d = Depot(empty_store())
        locs = d.locations()
        self.assertEqual([(l.code, l.name) for l in locs], [("MAIN", "Main")])

    def test_H02_add_location_and_list_by_code(self):
        d = depot()
        loc = d.add_location("AISLE-3", "  Aisle three ")
        self.assertEqual((loc.code, loc.name), ("AISLE-3", "Aisle three"))
        self.assertEqual([l.code for l in d.locations()], ["AISLE-3", "MAIN", "SHOP"])
        self.assertEqual(d.location("SHOP").name, "Shop floor")

    def test_H03_location_refusals(self):
        d = depot()
        self.assertEqual(code_of(d.add_location, "shop2", "x"), "INVALID_ARGUMENT")
        self.assertEqual(code_of(d.add_location, "9LIVES", "x"), "INVALID_ARGUMENT")
        self.assertEqual(code_of(d.add_location, "ABCDEFGHIJKLM", "x"), "INVALID_ARGUMENT")
        self.assertEqual(code_of(d.add_location, "ABCDEFGHIJKL", " "), "INVALID_ARGUMENT")
        self.assertEqual(code_of(d.add_location, "SHOP", "Again"), "DUPLICATE")
        self.assertEqual(code_of(d.location, "ATTIC"), "NO_SUCH_LOCATION")
        self.assertIsNotNone(d.add_location("ABCDEFGHIJKL", "Twelve"))

    def test_H04_receive_at_a_location_and_on_hand_per_location(self):
        d = depot()
        d.receive("SOAP-1", 7, "2026-04-01", location="SHOP")
        d.receive("SOAP-1", 5, "2026-04-02")
        self.assertEqual(d.on_hand("SOAP-1"), 12)
        self.assertEqual(d.on_hand("SOAP-1", location="SHOP"), 7)
        self.assertEqual(d.on_hand("SOAP-1", location="MAIN"), 5)
        self.assertEqual(d.on_hand("SOAP-1", "2026-04-01", location="MAIN"), 0)
        self.assertEqual(code_of(d.receive, "SOAP-1", 1, "2026-04-03", location="ATTIC"), "NO_SUCH_LOCATION")

    def test_H05_each_receipt_creates_a_numbered_lot(self):
        d = depot()
        a = d.receive("SOAP-1", 3, "2026-04-01")
        b = d.receive("TAPE-50", 2, "2026-04-01", expires="2026-09-30")
        c = d.receive("SOAP-1", 1, "2026-04-02", location="SHOP")
        self.assertEqual([(p.lot, p.qty) for p in a.lots], [("L1", 3)])
        self.assertEqual([(p.lot, p.qty) for p in b.lots], [("L2", 2)])
        self.assertEqual([(p.lot, p.qty) for p in c.lots], [("L3", 1)])
        lots = {l.id: (l.sku, l.received, l.expires) for l in d.data.lots}
        self.assertEqual(lots, {"L1": ("SOAP-1", "2026-04-01", None), "L2": ("TAPE-50", "2026-04-01", "2026-09-30"), "L3": ("SOAP-1", "2026-04-02", None)})

    def test_H06_movement_has_location_and_ref(self):
        d = depot()
        m = d.receive("SOAP-1", 3, "2026-04-01", "pallet", location="SHOP")
        self.assertEqual((m.id, m.kind, m.qty, m.location, m.ref, m.note), ("M1", "receive", 3, "SHOP", "", "pallet"))

    def test_H07_expiry_before_today_refused_same_day_allowed(self):
        d = depot()
        self.assertEqual(code_of(d.receive, "SOAP-1", 3, "2026-04-10", expires="2026-04-09"), "INVALID_DATE")
        self.assertEqual(d.data.lots, [])
        m = d.receive("SOAP-1", 3, "2026-04-10", expires="2026-04-10")
        self.assertEqual(m.lots[0].lot, "L1")

    def test_H08_lots_in_pick_order_no_expiry_last(self):
        d = depot()
        d.receive("SOAP-1", 1, "2026-04-01")  # L1 none
        d.receive("SOAP-1", 2, "2026-04-01", expires="2026-06-01")  # L2
        d.receive("SOAP-1", 3, "2026-04-01", expires="2026-05-01")  # L3
        d.receive("SOAP-1", 4, "2026-04-01")  # L4 none
        self.assertEqual([b.lot for b in d.lots("SOAP-1")], ["L3", "L2", "L1", "L4"])
        self.assertEqual([(b.qty, b.expires, b.allocated) for b in d.lots("SOAP-1")][:1], [(3, "2026-05-01", 0)])

    def test_H09_lots_ties_by_lot_number_then_location(self):
        d = depot()
        d.receive("SOAP-1", 2, "2026-04-01", expires="2026-05-01", location="SHOP")  # L1
        d.receive("SOAP-1", 2, "2026-04-01", expires="2026-05-01")  # L2
        d.transfer("SOAP-1", 1, "MAIN", "SHOP", "2026-04-02")  # L2 1 -> SHOP
        self.assertEqual([(b.lot, b.location, b.qty) for b in d.lots("SOAP-1")],
                         [("L1", "SHOP", 2), ("L2", "MAIN", 1), ("L2", "SHOP", 1)])
        self.assertEqual([(b.lot, b.location) for b in d.lots("SOAP-1", "SHOP")], [("L1", "SHOP"), ("L2", "SHOP")])

    def test_H10_issue_spans_lots_in_pick_order(self):
        d = depot()
        d.receive("SOAP-1", 5, "2026-04-01")  # L1
        d.receive("SOAP-1", 2, "2026-04-01", expires="2026-04-30")  # L2
        m = d.issue("SOAP-1", 4, "2026-04-05")
        self.assertEqual(m.qty, -4)
        self.assertEqual([(p.lot, p.qty) for p in m.lots], [("L2", -2), ("L1", -2)])
        self.assertEqual(len(d.history("SOAP-1")), 3)

    def test_H11_issue_cannot_use_expired_lots(self):
        d = depot()
        d.receive("SOAP-1", 5, "2026-04-01", expires="2026-04-15")
        self.assertEqual(code_of(d.issue, "SOAP-1", 1, "2026-04-16"), "INSUFFICIENT_STOCK")
        self.assertEqual(d.issue("SOAP-1", 1, "2026-04-15").qty, -1)

    def test_H12_issue_uses_only_its_location(self):
        d = depot()
        d.receive("SOAP-1", 5, "2026-04-01", location="SHOP")
        d.receive("SOAP-1", 1, "2026-04-01")
        self.assertEqual(code_of(d.issue, "SOAP-1", 2, "2026-04-02"), "INSUFFICIENT_STOCK")
        m = d.issue("SOAP-1", 5, "2026-04-02", location="SHOP")
        self.assertEqual((m.location, m.lots[0].lot), ("SHOP", "L1"))

    def test_H13_available_drops_expired_and_counts_locations(self):
        d = depot()
        d.receive("SOAP-1", 5, "2026-04-01", expires="2026-04-15")
        d.receive("SOAP-1", 3, "2026-04-01", location="SHOP")
        self.assertEqual(d.available("SOAP-1", "2026-04-15"), 8)
        self.assertEqual(d.available("SOAP-1", "2026-04-16"), 3)
        self.assertEqual(d.available("SOAP-1", "2026-04-16", location="MAIN"), 0)
        self.assertEqual(d.available("SOAP-1", "2026-04-16", location="SHOP"), 3)
        self.assertEqual(d.on_hand("SOAP-1"), 8)

    def test_H14_positive_adjust_is_a_new_lot_without_expiry(self):
        d = depot()
        d.receive("SOAP-1", 1, "2026-04-01", expires="2026-04-20")
        m = d.adjust("SOAP-1", 4, "2026-04-02", "found", location="SHOP")
        self.assertEqual((m.kind, m.qty, m.location, [(p.lot, p.qty) for p in m.lots]), ("adjust", 4, "SHOP", [("L2", 4)]))
        self.assertIsNone([l for l in d.data.lots if l.id == "L2"][0].expires)

    def test_H15_negative_adjust_takes_expired_lots_first(self):
        d = depot()
        d.receive("SOAP-1", 3, "2026-04-01")  # L1
        d.receive("SOAP-1", 2, "2026-04-01", expires="2026-04-03")  # L2
        m = d.adjust("SOAP-1", -3, "2026-04-10", "damaged")
        self.assertEqual([(p.lot, p.qty) for p in m.lots], [("L2", -2), ("L1", -1)])
        self.assertEqual(code_of(d.adjust, "SOAP-1", -3, "2026-04-10", "gone"), "INSUFFICIENT_STOCK")

    def test_H16_issue_check_order(self):
        d = depot()
        d.receive("SOAP-1", 1, "2026-04-05")
        self.assertEqual(code_of(d.issue, "NOPE", 0, "2026-04-04", location="ATTIC"), "NO_SUCH_ITEM")
        self.assertEqual(code_of(d.issue, "SOAP-1", 0, "2026-04-04", location="ATTIC"), "NO_SUCH_LOCATION")
        self.assertEqual(code_of(d.issue, "SOAP-1", 0, "2026-04-04"), "INVALID_ARGUMENT")
        self.assertEqual(code_of(d.issue, "SOAP-1", 9, "2026-04-04"), "INVALID_DATE")
        self.assertEqual(code_of(d.issue, "SOAP-1", 9, "2026-04-05"), "INSUFFICIENT_STOCK")


if __name__ == "__main__":
    unittest.main()

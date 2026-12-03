# Hidden fail-to-pass tests: transfers between locations.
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
    d.add_item("SOAP-1", "Hand soap", unit="box")
    d.add_location("SHOP", "Shop floor")
    d.add_location("YARD", "Yard")
    d.receive("SOAP-1", 3, "2026-04-01")  # L1 none
    d.receive("SOAP-1", 3, "2026-04-01", expires="2026-04-20")  # L2
    d.receive("SOAP-1", 3, "2026-04-01", expires="2026-04-10")  # L3
    return d


class TransfersTest(unittest.TestCase):
    def test_H17_transfer_returns_its_record(self):
        d = depot()
        t = d.transfer("SOAP-1", 5, "MAIN", "SHOP", "2026-04-02", "restock")
        self.assertEqual((t.id, t.sku, t.qty, t.source, t.dest, t.on), ("T1", "SOAP-1", 5, "MAIN", "SHOP", "2026-04-02"))
        self.assertEqual([(p.lot, p.qty) for p in t.lots], [("L3", 3), ("L2", 2)])

    def test_H18_transfer_moves_stock_between_locations(self):
        d = depot()
        d.transfer("SOAP-1", 5, "MAIN", "SHOP", "2026-04-02")
        self.assertEqual(d.on_hand("SOAP-1", location="MAIN"), 4)
        self.assertEqual(d.on_hand("SOAP-1", location="SHOP"), 5)
        self.assertEqual(d.on_hand("SOAP-1"), 9)

    def test_H19_lots_keep_id_and_expiry_at_destination(self):
        d = depot()
        d.transfer("SOAP-1", 4, "MAIN", "SHOP", "2026-04-02")
        self.assertEqual([(b.lot, b.qty, b.expires) for b in d.lots("SOAP-1", "SHOP")], [("L3", 3, "2026-04-10"), ("L2", 1, "2026-04-20")])
        self.assertEqual(len(d.data.lots), 3)

    def test_H20_two_movements_out_then_in(self):
        d = depot()
        d.transfer("SOAP-1", 2, "MAIN", "YARD", "2026-04-02")
        out, into = d.data.movements[-2], d.data.movements[-1]
        self.assertEqual((out.id, out.kind, out.qty, out.location, out.ref), ("M4", "transfer-out", -2, "MAIN", "T1"))
        self.assertEqual((into.id, into.kind, into.qty, into.location, into.ref), ("M5", "transfer-in", 2, "YARD", "T1"))
        self.assertEqual([(p.lot, p.qty) for p in out.lots], [("L3", -2)])
        self.assertEqual([(p.lot, p.qty) for p in into.lots], [("L3", 2)])

    def test_H21_transfer_ids_count_up(self):
        d = depot()
        d.transfer("SOAP-1", 1, "MAIN", "SHOP", "2026-04-02")
        d.transfer("SOAP-1", 1, "SHOP", "YARD", "2026-04-02")
        self.assertEqual(d.transfer("SOAP-1", 1, "MAIN", "YARD", "2026-04-03").id, "T3")

    def test_H22_transfer_skips_expired_lots(self):
        d = depot()
        t = d.transfer("SOAP-1", 4, "MAIN", "SHOP", "2026-04-11")
        self.assertEqual([(p.lot, p.qty) for p in t.lots], [("L2", 3), ("L1", 1)])
        self.assertEqual(code_of(d.transfer, "SOAP-1", 3, "MAIN", "SHOP", "2026-04-11"), "INSUFFICIENT_STOCK")

    def test_H23_same_location_refused(self):
        d = depot()
        self.assertEqual(code_of(d.transfer, "SOAP-1", 1, "SHOP", "SHOP", "2026-04-02"), "SAME_LOCATION")

    def test_H24_unknown_locations_and_item(self):
        d = depot()
        self.assertEqual(code_of(d.transfer, "SOAP-1", 1, "ATTIC", "SHOP", "2026-04-02"), "NO_SUCH_LOCATION")
        self.assertEqual(code_of(d.transfer, "SOAP-1", 1, "MAIN", "ATTIC", "2026-04-02"), "NO_SUCH_LOCATION")
        self.assertEqual(code_of(d.transfer, "SOAP-9", 1, "ATTIC", "ATTIC", "2026-04-02"), "NO_SUCH_ITEM")

    def test_H25_refused_transfer_changes_nothing(self):
        d = depot()
        self.assertEqual(code_of(d.transfer, "SOAP-1", 10, "MAIN", "SHOP", "2026-04-02"), "INSUFFICIENT_STOCK")
        self.assertEqual(code_of(d.transfer, "SOAP-1", 1, "MAIN", "SHOP", "2026-03-31"), "INVALID_DATE")
        self.assertEqual(len(d.data.movements), 3)
        self.assertEqual(d.transfer("SOAP-1", 1, "MAIN", "SHOP", "2026-04-02").id, "T1")

    def test_H26_transfer_check_order(self):
        d = depot()
        self.assertEqual(code_of(d.transfer, "SOAP-1", 1, "MAIN", "SHOP", "04/02/2026"), "INVALID_DATE")
        self.assertEqual(code_of(d.transfer, "SOAP-1", -1, "SHOP", "SHOP", "2026-04-02"), "INVALID_ARGUMENT")
        self.assertEqual(code_of(d.transfer, "SOAP-1", 99, "SHOP", "SHOP", "2026-03-01"), "SAME_LOCATION")
        self.assertEqual(code_of(d.transfer, "SOAP-1", 99, "MAIN", "SHOP", "2026-03-01"), "INVALID_DATE")


if __name__ == "__main__":
    unittest.main()

# Hidden fail-to-pass tests: cycle counts.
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
    d.add_item("YOGURT", "Yogurt cup")
    d.add_location("SHOP", "Shop floor")
    d.receive("YOGURT", 5, "2026-05-01", expires="2026-05-20")  # L1
    d.receive("YOGURT", 5, "2026-05-01", expires="2026-05-08")  # L2
    d.receive("YOGURT", 5, "2026-05-01")  # L3
    d.receive("YOGURT", 2, "2026-05-01", location="SHOP")  # L4
    return d


class CountsTest(unittest.TestCase):
    def test_H65_count_record(self):
        d = depot()
        c = d.count("YOGURT", "MAIN", 15, "2026-05-02")
        self.assertEqual((c.id, c.sku, c.location, c.on, c.expected, c.counted, c.variance),
                         ("C1", "YOGURT", "MAIN", "2026-05-02", 15, 15, 0))
        self.assertEqual(len(d.data.movements), 4)

    def test_H66_expected_includes_expired_and_allocated(self):
        d = depot()
        d.create_so("Deli", [("YOGURT", 3)], "2026-05-02")
        d.allocate("SO1", "2026-05-02")
        c = d.count("YOGURT", "MAIN", 15, "2026-05-10")
        self.assertEqual((c.expected, c.variance), (15, 0))

    def test_H67_positive_variance_new_lot(self):
        d = depot()
        c = d.count("YOGURT", "SHOP", 6, "2026-05-02", "back room")
        self.assertEqual(c.variance, 4)
        m = d.data.movements[-1]
        self.assertEqual((m.kind, m.qty, m.location, m.ref, m.note), ("count", 4, "SHOP", "C1", "back room"))
        self.assertEqual([(p.lot, p.qty) for p in m.lots], [("L5", 4)])
        self.assertIsNone(d.data.lots[-1].expires)
        self.assertEqual(d.on_hand("YOGURT", location="SHOP"), 6)

    def test_H68_negative_variance_free_stock_in_pick_order(self):
        d = depot()
        d.count("YOGURT", "MAIN", 8, "2026-05-02")
        m = d.data.movements[-1]
        self.assertEqual((m.kind, m.qty, m.ref), ("count", -7, "C1"))
        self.assertEqual([(p.lot, p.qty) for p in m.lots], [("L2", -5), ("L1", -2)])

    def test_H69_negative_variance_includes_expired_lots(self):
        d = depot()
        d.issue("YOGURT", 5, "2026-05-02")  # takes L2
        d.receive("YOGURT", 1, "2026-05-02", expires="2026-05-03")  # L5
        d.count("YOGURT", "MAIN", 10, "2026-05-10")
        self.assertEqual([(p.lot, p.qty) for p in d.data.movements[-1].lots], [("L5", -1)])

    def test_H70_shortfall_beyond_free_stock_takes_newest_order_allocation(self):
        d = depot()
        d.create_so("Old", [("YOGURT", 3)], "2026-05-02")
        d.create_so("New", [("YOGURT", 3)], "2026-05-02")
        d.allocate("SO1", "2026-05-02")  # L2 3
        d.allocate("SO2", "2026-05-02")  # L2 2, L1 1
        d.count("YOGURT", "MAIN", 4, "2026-05-02")  # -11: free L1 4 + L3 5, then 2 held in L2: SO2's first
        m = d.data.movements[-1]
        self.assertEqual(m.qty, -11)
        self.assertEqual([(p.lot, p.qty) for p in m.lots], [("L2", -2), ("L1", -4), ("L3", -5)])
        self.assertEqual([(a.so, a.lot, a.qty) for a in d.allocations()], [("SO1", "L2", 3), ("SO2", "L1", 1)])

    def test_H71_allocation_reduced_to_zero_disappears(self):
        d = depot()
        d.create_so("Old", [("YOGURT", 10)], "2026-05-02")
        d.create_so("New", [("YOGURT", 5)], "2026-05-02")
        d.allocate("SO1", "2026-05-02")  # L2 5, L1 5
        d.allocate("SO2", "2026-05-02")  # L3 5
        d.count("YOGURT", "MAIN", 9, "2026-05-02")  # -6, nothing free: held stock in pick order, L2 (SO1) then L1 (SO1)
        self.assertEqual([(a.so, a.lot, a.qty) for a in d.allocations()], [("SO1", "L1", 4), ("SO2", "L3", 5)])

    def test_H72_count_refusals(self):
        d = depot()
        self.assertEqual(code_of(d.count, "MILK", "ATTIC", -1, "2026-05-02"), "NO_SUCH_ITEM")
        self.assertEqual(code_of(d.count, "YOGURT", "ATTIC", -1, "2026-05-02"), "NO_SUCH_LOCATION")
        self.assertEqual(code_of(d.count, "YOGURT", "MAIN", -1, "2026-04-02"), "INVALID_ARGUMENT")
        self.assertEqual(code_of(d.count, "YOGURT", "MAIN", 3, "2026-04-30"), "INVALID_DATE")
        self.assertEqual(code_of(d.count, "YOGURT", "MAIN", 3, "2026-5-2"), "INVALID_DATE")
        self.assertEqual(d.counts(), [])

    def test_H73_count_ids_and_listing(self):
        d = depot()
        d.add_item("TAPE-50", "Packing tape")
        d.count("YOGURT", "MAIN", 15, "2026-05-02")
        d.count("TAPE-50", "SHOP", 0, "2026-05-02")
        c3 = d.count("YOGURT", "SHOP", 1, "2026-05-03")
        self.assertEqual(c3.id, "C3")
        self.assertEqual([c.id for c in d.counts()], ["C1", "C2", "C3"])
        self.assertEqual([c.id for c in d.counts("YOGURT")], ["C1", "C3"])

    def test_H74_count_to_zero_on_hand_zero(self):
        d = depot()
        d.count("YOGURT", "SHOP", 0, "2026-05-02")
        self.assertEqual(d.on_hand("YOGURT", location="SHOP"), 0)
        self.assertEqual(d.lots("YOGURT", "SHOP"), [])


if __name__ == "__main__":
    unittest.main()

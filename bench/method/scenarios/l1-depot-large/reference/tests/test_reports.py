import unittest

from depot.errors import DepotError
from depot.models import ReorderRow, StockRow, empty_store
from depot.service import Depot


def depot() -> Depot:
    d = Depot(empty_store())
    d.add_item("MILK-1", "Milk 1l", reorder_point=10)
    d.add_item("BOLT-M6", "Hex bolt M6", unit="box", reorder_point=5)
    d.add_item("GLUE-1", "Wood glue")
    d.add_location("VAN", "Delivery van")
    d.receive("MILK-1", 4, "2026-03-01", expires="2026-03-20")  # L1
    d.receive("MILK-1", 4, "2026-03-01", expires="2026-03-05")  # L2
    d.receive("MILK-1", 3, "2026-03-01", location="VAN", expires="2026-03-08")  # L3
    d.receive("BOLT-M6", 12, "2026-03-01")  # L4
    return d


class StockReportTest(unittest.TestCase):
    def test_rows_for_every_item(self):
        d = depot()
        d.create_so("Cafe", [("MILK-1", 5)], "2026-03-02")
        d.allocate("SO1", "2026-03-02")  # L2 4, L1 1
        d.create_po("Acme", [("BOLT-M6", 6)], "2026-03-02")
        self.assertEqual(d.stock_report("2026-03-02"), [
            StockRow("BOLT-M6", 12, 0, 12, 0, 6),
            StockRow("GLUE-1", 0, 0, 0, 0, 0),
            StockRow("MILK-1", 11, 5, 6, 0, 0),
        ])
        # on 03-06 L2 has expired: its allocation no longer counts as allocated
        self.assertEqual(d.stock_report("2026-03-06")[2], StockRow("MILK-1", 11, 1, 6, 4, 0))
        self.assertEqual(d.stock_report("2026-03-09", "VAN")[2], StockRow("MILK-1", 3, 0, 0, 3, 0))

    def test_reports_change_nothing(self):
        d = depot()
        d.create_so("Cafe", [("MILK-1", 5)], "2026-03-02")
        d.allocate("SO1", "2026-03-02")
        before = len(d.allocations())
        d.stock_report("2026-03-30")
        d.expiring("2026-03-30")
        d.reorder_report("2026-03-30")
        self.assertEqual(len(d.allocations()), before)


class ExpiringTest(unittest.TestCase):
    def test_window_is_inclusive_and_ordered(self):
        d = depot()
        self.assertEqual([(b.lot, b.location) for b in d.expiring("2026-03-05", 3)], [("L2", "MAIN"), ("L3", "VAN")])
        self.assertEqual([b.lot for b in d.expiring("2026-03-05", 2)], ["L2"])
        self.assertEqual([b.lot for b in d.expiring("2026-03-06", 30)], ["L3", "L1"])
        self.assertEqual([b.lot for b in d.expiring("2026-03-01", 30, "VAN")], ["L3"])
        self.assertEqual([b.lot for b in d.expiring("2026-03-20", 0)], ["L1"])

    def test_bad_days(self):
        with self.assertRaises(DepotError) as cm:
            depot().expiring("2026-03-01", -1)
        self.assertEqual(cm.exception.code, "INVALID_ARGUMENT")


class ReorderTest(unittest.TestCase):
    def test_reorder_counts_available_and_on_order(self):
        d = depot()
        self.assertEqual(d.reorder_report("2026-03-02"), [])
        # MILK-1: 11 available on 03-02, 7 on 03-06 (L2 expired) <= 10
        self.assertEqual(d.reorder_report("2026-03-06"), [ReorderRow("MILK-1", 7, 0, 10, 13)])
        d.create_po("Dairy", [("MILK-1", 3)], "2026-03-06")
        self.assertEqual(d.reorder_report("2026-03-06"), [ReorderRow("MILK-1", 7, 3, 10, 10)])
        d.create_po("Dairy", [("MILK-1", 1)], "2026-03-06")
        self.assertEqual(d.reorder_report("2026-03-06"), [])

    def test_allocations_reduce_the_position(self):
        d = depot()
        d.create_so("Shop", [("BOLT-M6", 8)], "2026-03-02")
        d.allocate("SO1", "2026-03-02")
        self.assertEqual(d.reorder_report("2026-03-02"), [ReorderRow("BOLT-M6", 4, 0, 5, 6)])


if __name__ == "__main__":
    unittest.main()

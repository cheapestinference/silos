# Hidden fail-to-pass tests: stock report, expiring report, reorder report.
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


def row(r):
    return (r.sku, r.on_hand, r.allocated, r.available, r.expired, r.on_order)


def depot():
    d = Depot(empty_store())
    d.add_item("YOGURT", "Yogurt cup", reorder_point=12)
    d.add_item("TAPE-50", "Packing tape", unit="roll", reorder_point=4)
    d.add_item("ANCHOR-2", "Wall anchor", unit="box")
    d.add_location("SHOP", "Shop floor")
    d.receive("YOGURT", 5, "2026-05-01", expires="2026-05-20")  # L1
    d.receive("YOGURT", 5, "2026-05-01", expires="2026-05-08")  # L2
    d.receive("YOGURT", 3, "2026-05-01", location="SHOP", expires="2026-05-12")  # L3
    d.receive("TAPE-50", 9, "2026-05-01")  # L4
    return d


class ReportsTest(unittest.TestCase):
    def test_H75_stock_report_rows_by_sku(self):
        d = depot()
        self.assertEqual([row(r) for r in d.stock_report("2026-05-02")], [
            ("ANCHOR-2", 0, 0, 0, 0, 0),
            ("TAPE-50", 9, 0, 9, 0, 0),
            ("YOGURT", 13, 0, 13, 0, 0),
        ])

    def test_H76_stock_report_allocated_and_on_order(self):
        d = depot()
        d.create_so("Deli", [("YOGURT", 7)], "2026-05-02")
        d.allocate("SO1", "2026-05-02")
        d.create_po("Dairy", [("YOGURT", 10), ("ANCHOR-2", 3)], "2026-05-02")
        rows = {r.sku: row(r) for r in d.stock_report("2026-05-02")}
        self.assertEqual(rows["YOGURT"], ("YOGURT", 13, 7, 6, 0, 10))
        self.assertEqual(rows["ANCHOR-2"], ("ANCHOR-2", 0, 0, 0, 0, 3))

    def test_H77_stock_report_expired_lots(self):
        d = depot()
        self.assertEqual(row(d.stock_report("2026-05-09")[2]), ("YOGURT", 13, 0, 8, 5, 0))
        self.assertEqual(row(d.stock_report("2026-05-13")[2]), ("YOGURT", 13, 0, 5, 8, 0))

    def test_H78_allocation_on_expired_lot_counts_as_expired(self):
        d = depot()
        d.create_so("Deli", [("YOGURT", 7)], "2026-05-02")
        d.allocate("SO1", "2026-05-02")  # L2 5, L1 2
        self.assertEqual(row(d.stock_report("2026-05-09")[2]), ("YOGURT", 13, 2, 6, 5, 0))

    def test_H79_stock_report_for_one_location(self):
        d = depot()
        self.assertEqual([row(r) for r in d.stock_report("2026-05-02", location="SHOP")], [
            ("ANCHOR-2", 0, 0, 0, 0, 0),
            ("TAPE-50", 0, 0, 0, 0, 0),
            ("YOGURT", 3, 0, 3, 0, 0),
        ])
        self.assertEqual(code_of(d.stock_report, "2026-05-02", location="ATTIC"), "NO_SUCH_LOCATION")

    def test_H80_expiring_window_inclusive(self):
        d = depot()
        self.assertEqual([(b.lot, b.location, b.qty) for b in d.expiring("2026-05-08", 4)], [("L2", "MAIN", 5), ("L3", "SHOP", 3)])
        self.assertEqual([b.lot for b in d.expiring("2026-05-08", 3)], ["L2"])
        self.assertEqual([b.lot for b in d.expiring("2026-05-09", 3)], ["L3"])
        self.assertEqual([b.lot for b in d.expiring("2026-05-13", 3)], [])

    def test_H81_expiring_default_30_days_and_order(self):
        d = depot()
        d.receive("TAPE-50", 1, "2026-05-01", expires="2026-05-08")  # L5
        self.assertEqual([b.lot for b in d.expiring("2026-04-08")], ["L2", "L5"])
        self.assertEqual([b.lot for b in d.expiring("2026-04-07")], [])
        self.assertEqual([b.lot for b in d.expiring("2026-04-21")], ["L2", "L5", "L3", "L1"])
        self.assertEqual([b.lot for b in d.expiring("2026-05-01", 30, location="MAIN")], ["L2", "L5", "L1"])

    def test_H82_expiring_skips_empty_lots_and_bad_days(self):
        d = depot()
        d.issue("YOGURT", 5, "2026-05-02")  # empties L2
        self.assertEqual([b.lot for b in d.expiring("2026-05-01", 11)], ["L3"])
        self.assertEqual(code_of(d.expiring, "2026-05-01", -2), "INVALID_ARGUMENT")

    def test_H83_reorder_report_rows(self):
        d = depot()
        self.assertEqual(d.reorder_report("2026-05-02"), [])
        rows = d.reorder_report("2026-05-09")  # YOGURT available 8 <= 12
        self.assertEqual([(r.sku, r.available, r.on_order, r.reorder_point, r.suggested) for r in rows], [("YOGURT", 8, 0, 12, 16)])

    def test_H84_reorder_on_order_counts(self):
        d = depot()
        d.create_po("Dairy", [("YOGURT", 4)], "2026-05-09")
        rows = d.reorder_report("2026-05-09")
        self.assertEqual([(r.sku, r.available, r.on_order, r.suggested) for r in rows], [("YOGURT", 8, 4, 12)])
        d.create_po("Dairy", [("YOGURT", 1)], "2026-05-09")
        self.assertEqual(d.reorder_report("2026-05-09"), [])

    def test_H85_reorder_at_exactly_the_point_and_allocations(self):
        d = depot()
        d.create_so("Shop", [("TAPE-50", 5)], "2026-05-02")
        d.allocate("SO1", "2026-05-02")
        rows = d.reorder_report("2026-05-02")
        self.assertEqual([(r.sku, r.available, r.suggested) for r in rows], [("TAPE-50", 4, 4)])

    def test_H86_reports_do_not_release_allocations(self):
        d = depot()
        d.create_so("Deli", [("YOGURT", 7)], "2026-05-02")
        d.allocate("SO1", "2026-05-02")
        d.stock_report("2026-06-30")
        d.reorder_report("2026-06-30")
        d.expiring("2026-06-30")
        self.assertEqual(sum(a.qty for a in d.allocations("SO1")), 7)


if __name__ == "__main__":
    unittest.main()

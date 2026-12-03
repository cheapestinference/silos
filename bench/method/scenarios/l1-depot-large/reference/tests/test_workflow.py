"""End to end: one week of a small depot through every part, and the order
in which refusals are checked across operations."""
import unittest

from depot.errors import DepotError
from depot.models import empty_store
from depot.service import Depot


def code_of(fn, *args, **kwargs) -> str:
    try:
        fn(*args, **kwargs)
    except DepotError as e:
        return e.code
    return "no error"


class WeekTest(unittest.TestCase):
    def test_a_week_of_work(self):
        d = Depot(empty_store())
        d.add_item("MILK-1", "Milk 1l", reorder_point=12)
        d.add_item("CUP-8", "Paper cup", unit="box", reorder_point=2)
        d.add_location("VAN", "Delivery van")

        # Monday: order and receive part of it
        d.create_po("Dairy", [("MILK-1", 24)], "2026-03-02")
        d.create_po("Paper", [("CUP-8", 6)], "2026-03-02")
        d.receive_po("PO1", "MILK-1", 12, "2026-03-02", expires="2026-03-09")
        d.receive_po("PO2", "CUP-8", 6, "2026-03-02")
        self.assertEqual([po.status for po in d.purchase_orders()], ["partial", "received"])

        # Tuesday: the rest of the milk arrives, fresher
        d.receive_po("PO1", "MILK-1", 12, "2026-03-03", expires="2026-03-12")
        self.assertEqual(d.on_order("MILK-1"), 0)

        # Wednesday: load the van and take an order from it
        t = d.transfer("MILK-1", 8, "MAIN", "VAN", "2026-03-04")
        self.assertEqual([(p.lot, p.qty) for p in t.lots], [("L1", 8)])
        so = d.create_so("Cafe", [("MILK-1", 10), ("CUP-8", 1)], "2026-03-04", location="VAN")
        d.allocate(so.id, "2026-03-04")
        self.assertEqual(sum(a.qty for a in d.allocations(so.id)), 8)
        d.ship(so.id, "2026-03-04")
        self.assertEqual(so.status, "partial")

        # Thursday: count the main shelf, a bottle is missing
        c = d.count("MILK-1", "MAIN", 15, "2026-03-05")
        self.assertEqual((c.expected, c.variance), (16, -1))

        # the following Tuesday: the first lot has expired
        rows = {r.sku: r for r in d.stock_report("2026-03-10")}
        self.assertEqual((rows["MILK-1"].on_hand, rows["MILK-1"].expired, rows["MILK-1"].available), (15, 3, 12))
        self.assertEqual([r.sku for r in d.reorder_report("2026-03-10")], ["MILK-1"])
        self.assertEqual([b.lot for b in d.expiring("2026-03-10", 2)], ["L3"])
        d.adjust("MILK-1", -3, "2026-03-10", "expired")
        self.assertEqual([b.lot for b in d.lots("MILK-1")], ["L3"])

        # the van tops the order up from the main shelf
        d.transfer("MILK-1", 2, "MAIN", "VAN", "2026-03-10")
        d.allocate(so.id, "2026-03-10")
        d.ship(so.id, "2026-03-10")
        self.assertEqual([ln.shipped for ln in so.lines], [10, 0])
        self.assertEqual(d.cancel_so(so.id).status, "cancelled")
        self.assertEqual(d.on_hand("MILK-1"), 10)


class CheckOrderTest(unittest.TestCase):
    def setUp(self):
        self.d = Depot(empty_store())
        self.d.add_item("MILK-1", "Milk 1l")
        self.d.receive("MILK-1", 2, "2026-03-05")
        self.d.create_po("Dairy", [("MILK-1", 2)], "2026-03-05")
        self.d.create_so("Cafe", [("MILK-1", 1)], "2026-03-05")

    def test_malformed_dates_come_first(self):
        d = self.d
        self.assertEqual(code_of(d.receive, "NOPE", 0, "03/05/2026"), "INVALID_DATE")
        self.assertEqual(code_of(d.receive_po, "PO9", "NOPE", 0, "2026-03-06", expires="later"), "INVALID_DATE")
        self.assertEqual(code_of(d.allocate, "SO9", "2026-02-30"), "INVALID_DATE")
        self.assertEqual(code_of(d.count, "NOPE", "ROOF", -1, "2026-3-5"), "INVALID_DATE")

    def test_unknown_records_come_before_values(self):
        d = self.d
        self.assertEqual(code_of(d.receive, "MILK-1", 0, "2026-03-06", location="ROOF"), "NO_SUCH_LOCATION")
        self.assertEqual(code_of(d.create_so, "", [("MILK-1", 0)], "2026-03-06", location="ROOF"), "NO_SUCH_LOCATION")
        self.assertEqual(code_of(d.receive_po, "PO1", "MILK-1", 0, "2026-03-06", location="ROOF"), "NO_SUCH_LOCATION")

    def test_values_come_before_state_and_state_before_backdating(self):
        d = self.d
        d.receive_po("PO1", "MILK-1", 2, "2026-03-05")
        self.assertEqual(code_of(d.receive_po, "PO1", "MILK-1", 0, "2026-03-01"), "INVALID_ARGUMENT")
        self.assertEqual(code_of(d.receive_po, "PO1", "MILK-1", 5, "2026-03-01"), "PO_STATE")

    def test_backdating_comes_before_quantities(self):
        d = self.d
        self.assertEqual(code_of(d.issue, "MILK-1", 50, "2026-03-04"), "INVALID_DATE")
        self.assertEqual(code_of(d.receive_po, "PO1", "MILK-1", 5, "2026-03-04"), "INVALID_DATE")
        self.assertEqual(code_of(d.receive_po, "PO1", "MILK-1", 5, "2026-03-05"), "OVER_RECEIPT")


if __name__ == "__main__":
    unittest.main()

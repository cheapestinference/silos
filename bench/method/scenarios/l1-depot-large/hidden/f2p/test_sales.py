# Hidden fail-to-pass tests: sales orders, allocation, shipping, cancelling.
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


def allocs(d, so_id=None):
    return [(a.so, a.sku, a.lot, a.location, a.qty) for a in d.allocations(so_id)]


def depot():
    d = Depot(empty_store())
    d.add_item("YOGURT", "Yogurt cup")
    d.add_item("TAPE-50", "Packing tape", unit="roll")
    d.add_location("SHOP", "Shop floor")
    d.receive("YOGURT", 5, "2026-05-01", expires="2026-05-20")  # L1
    d.receive("YOGURT", 5, "2026-05-01", expires="2026-05-08")  # L2
    d.receive("YOGURT", 5, "2026-05-01")  # L3
    d.receive("TAPE-50", 6, "2026-05-01", location="SHOP")  # L4
    return d


class SalesTest(unittest.TestCase):
    def test_H43_create_so_shape(self):
        d = depot()
        so = d.create_so(" Bistro ", [("YOGURT", 7), ("TAPE-50", 1)], "2026-05-02", location="SHOP")
        self.assertEqual((so.id, so.customer, so.created, so.location, so.status), ("SO1", "Bistro", "2026-05-02", "SHOP", "open"))
        self.assertEqual([(l.sku, l.qty, l.shipped) for l in so.lines], [("YOGURT", 7, 0), ("TAPE-50", 1, 0)])
        self.assertEqual(d.create_so("Deli", [("YOGURT", 1)], "2026-05-02").location, "MAIN")
        self.assertEqual(d.sales_order("SO2").customer, "Deli")

    def test_H44_create_so_refusals(self):
        d = depot()
        self.assertEqual(code_of(d.create_so, "Deli", [("MILK", 1)], "2026-05-02"), "NO_SUCH_ITEM")
        self.assertEqual(code_of(d.create_so, "Deli", [("YOGURT", 1)], "2026-05-02", location="ATTIC"), "NO_SUCH_LOCATION")
        self.assertEqual(code_of(d.create_so, " ", [("YOGURT", 1)], "2026-05-02"), "INVALID_ARGUMENT")
        self.assertEqual(code_of(d.create_so, "Deli", [], "2026-05-02"), "INVALID_ARGUMENT")
        self.assertEqual(code_of(d.create_so, "Deli", [("YOGURT", 0)], "2026-05-02"), "INVALID_ARGUMENT")
        self.assertEqual(code_of(d.create_so, "Deli", [("YOGURT", 1), ("YOGURT", 2)], "2026-05-02"), "DUPLICATE")
        self.assertEqual(code_of(d.sales_order, "SO1"), "NO_SUCH_SO")

    def test_H45_allocate_in_pick_order(self):
        d = depot()
        d.create_so("Deli", [("YOGURT", 8)], "2026-05-02")
        made = d.allocate("SO1", "2026-05-02")
        self.assertEqual([(a.so, a.sku, a.lot, a.location, a.qty) for a in made],
                         [("SO1", "YOGURT", "L2", "MAIN", 5), ("SO1", "YOGURT", "L1", "MAIN", 3)])

    def test_H46_allocation_reduces_available_not_on_hand(self):
        d = depot()
        d.create_so("Deli", [("YOGURT", 8)], "2026-05-02")
        d.allocate("SO1", "2026-05-02")
        self.assertEqual(d.available("YOGURT", "2026-05-02"), 7)
        self.assertEqual(d.on_hand("YOGURT"), 15)
        self.assertEqual([(b.lot, b.qty, b.allocated) for b in d.lots("YOGURT")], [("L2", 5, 5), ("L1", 5, 3), ("L3", 5, 0)])

    def test_H47_short_stock_allocates_what_there_is(self):
        d = depot()
        d.create_so("Deli", [("YOGURT", 40), ("TAPE-50", 1)], "2026-05-02")
        made = d.allocate("SO1", "2026-05-02")
        self.assertEqual(sum(a.qty for a in made if a.sku == "YOGURT"), 15)
        self.assertEqual([a for a in made if a.sku == "TAPE-50"], [])

    def test_H48_allocate_only_unexpired_at_order_location(self):
        d = depot()
        d.create_so("Shop", [("TAPE-50", 2), ("YOGURT", 2)], "2026-05-02", location="SHOP")
        self.assertEqual([(a.sku, a.lot, a.location) for a in d.allocate("SO1", "2026-05-02")], [("TAPE-50", "L4", "SHOP")])
        d.create_so("Deli", [("YOGURT", 4)], "2026-05-09")
        self.assertEqual([(a.lot, a.qty) for a in d.allocate("SO2", "2026-05-09")], [("L1", 4)])

    def test_H49_second_allocate_tops_up_and_merges_records(self):
        d = depot()
        d.create_so("Deli", [("YOGURT", 18)], "2026-05-02")
        d.allocate("SO1", "2026-05-02")
        d.receive("YOGURT", 4, "2026-05-03", expires="2026-05-08")  # L5
        made = d.allocate("SO1", "2026-05-03")
        self.assertEqual([(a.lot, a.qty) for a in made], [("L5", 3)])
        self.assertEqual(allocs(d, "SO1"), [
            ("SO1", "YOGURT", "L2", "MAIN", 5), ("SO1", "YOGURT", "L1", "MAIN", 5),
            ("SO1", "YOGURT", "L3", "MAIN", 5), ("SO1", "YOGURT", "L5", "MAIN", 3),
        ])

    def test_H50_merge_same_lot_into_one_record(self):
        d = depot()
        d.create_so("Deli", [("YOGURT", 2)], "2026-05-02")
        d.allocate("SO1", "2026-05-02")
        d.sales_order("SO1").lines[0].qty = 4
        self.assertEqual([(a.lot, a.qty) for a in d.allocate("SO1", "2026-05-02")], [("L2", 2)])
        self.assertEqual(allocs(d, "SO1"), [("SO1", "YOGURT", "L2", "MAIN", 4)])

    def test_H51_allocated_stock_is_not_free_for_issue_or_other_orders(self):
        d = depot()
        d.create_so("Deli", [("YOGURT", 12)], "2026-05-02")
        d.allocate("SO1", "2026-05-02")
        self.assertEqual(code_of(d.issue, "YOGURT", 4, "2026-05-02"), "INSUFFICIENT_STOCK")
        d.create_so("Cafe", [("YOGURT", 5)], "2026-05-02")
        self.assertEqual([(a.lot, a.qty) for a in d.allocate("SO2", "2026-05-02")], [("L3", 3)])

    def test_H52_allocations_listing(self):
        d = depot()
        d.create_so("Deli", [("YOGURT", 1)], "2026-05-02")
        d.create_so("Shop", [("TAPE-50", 1)], "2026-05-02", location="SHOP")
        d.allocate("SO2", "2026-05-02")
        d.allocate("SO1", "2026-05-02")
        self.assertEqual([a.so for a in d.allocations()], ["SO2", "SO1"])
        self.assertEqual(allocs(d, "SO1"), [("SO1", "YOGURT", "L2", "MAIN", 1)])
        self.assertEqual(code_of(d.allocations, "SO7"), "NO_SUCH_SO")

    def test_H53_ship_records_one_movement_per_line(self):
        d = depot()
        d.receive("TAPE-50", 3, "2026-05-01")  # L5 at MAIN
        d.create_so("Deli", [("YOGURT", 7), ("TAPE-50", 2)], "2026-05-02")
        d.allocate("SO1", "2026-05-02")
        moved = d.ship("SO1", "2026-05-03", "courier")
        self.assertEqual([(m.kind, m.sku, m.qty, m.location, m.ref, m.note) for m in moved],
                         [("ship", "YOGURT", -7, "MAIN", "SO1", "courier"), ("ship", "TAPE-50", -2, "MAIN", "SO1", "courier")])
        self.assertEqual([(p.lot, p.qty) for p in moved[0].lots], [("L2", -5), ("L1", -2)])
        self.assertEqual(d.on_hand("YOGURT"), 8)

    def test_H54_ship_completes_the_order(self):
        d = depot()
        so = d.create_so("Deli", [("YOGURT", 7)], "2026-05-02")
        d.allocate("SO1", "2026-05-02")
        d.ship("SO1", "2026-05-02")
        self.assertEqual((so.status, so.lines[0].shipped), ("shipped", 7))
        self.assertEqual(d.allocations("SO1"), [])

    def test_H55_partial_shipment(self):
        d = depot()
        so = d.create_so("Deli", [("YOGURT", 20), ("TAPE-50", 1)], "2026-05-02")
        d.allocate("SO1", "2026-05-02")
        moved = d.ship("SO1", "2026-05-02")
        self.assertEqual([m.qty for m in moved], [-15])
        self.assertEqual(so.status, "partial")
        self.assertEqual([l.shipped for l in so.lines], [15, 0])
        other = d.create_so("Cafe", [("TAPE-50", 1), ("YOGURT", 1)], "2026-05-02")
        d.receive("YOGURT", 1, "2026-05-02")
        d.allocate(other.id, "2026-05-02")
        d.ship(other.id, "2026-05-02")
        self.assertEqual(([l.shipped for l in other.lines], other.status), ([0, 1], "partial"))

    def test_H56_nothing_to_ship(self):
        d = depot()
        d.create_so("Deli", [("YOGURT", 2)], "2026-05-02")
        self.assertEqual(code_of(d.ship, "SO1", "2026-05-02"), "NOTHING_TO_SHIP")
        self.assertEqual(d.sales_order("SO1").status, "open")

    def test_H57_expired_allocations_released_at_ship(self):
        d = depot()
        so = d.create_so("Deli", [("YOGURT", 8)], "2026-05-02")
        d.allocate("SO1", "2026-05-02")  # L2 5 (exp 05-08), L1 3
        moved = d.ship("SO1", "2026-05-09")
        self.assertEqual([(p.lot, p.qty) for p in moved[0].lots], [("L1", -3)])
        self.assertEqual((so.status, so.lines[0].shipped), ("partial", 3))
        self.assertEqual(d.allocations("SO1"), [])
        self.assertEqual(d.on_hand("YOGURT", location="MAIN"), 12)

    def test_H58_expired_allocations_released_at_allocate(self):
        d = depot()
        d.create_so("Deli", [("YOGURT", 6)], "2026-05-02")
        d.allocate("SO1", "2026-05-02")  # L2 5, L1 1
        made = d.allocate("SO1", "2026-05-09")
        self.assertEqual([(a.lot, a.qty) for a in made], [("L1", 4), ("L3", 1)])
        self.assertEqual(allocs(d, "SO1"), [("SO1", "YOGURT", "L1", "MAIN", 5), ("SO1", "YOGURT", "L3", "MAIN", 1)])

    def test_H59_all_expired_nothing_to_ship_changes_nothing(self):
        d = depot()
        d.create_so("Deli", [("YOGURT", 5)], "2026-05-02")
        d.allocate("SO1", "2026-05-02")  # L2 5
        self.assertEqual(code_of(d.ship, "SO1", "2026-05-09"), "NOTHING_TO_SHIP")
        self.assertEqual(allocs(d, "SO1"), [("SO1", "YOGURT", "L2", "MAIN", 5)])
        self.assertEqual(len(d.data.movements), 4)

    def test_H60_cancel_releases_allocations(self):
        d = depot()
        d.create_so("Deli", [("YOGURT", 12)], "2026-05-02")
        d.allocate("SO1", "2026-05-02")
        so = d.cancel_so("SO1")
        self.assertEqual(so.status, "cancelled")
        self.assertEqual(d.allocations(), [])
        self.assertEqual(d.available("YOGURT", "2026-05-02"), 15)

    def test_H61_cancel_a_partial_order(self):
        d = depot()
        d.create_so("Deli", [("YOGURT", 20)], "2026-05-02")
        d.allocate("SO1", "2026-05-02")
        d.ship("SO1", "2026-05-02")
        self.assertEqual(d.cancel_so("SO1").status, "cancelled")

    def test_H62_finished_orders_refuse_with_so_state(self):
        d = depot()
        d.create_so("Deli", [("YOGURT", 1)], "2026-05-02")
        d.allocate("SO1", "2026-05-02")
        d.ship("SO1", "2026-05-02")
        d.create_so("Cafe", [("YOGURT", 1)], "2026-05-02")
        d.cancel_so("SO2")
        for so_id in ("SO1", "SO2"):
            self.assertEqual(code_of(d.allocate, so_id, "2026-05-02"), "SO_STATE")
            self.assertEqual(code_of(d.ship, so_id, "2026-05-02"), "SO_STATE")
            self.assertEqual(code_of(d.cancel_so, so_id), "SO_STATE")

    def test_H63_ship_cannot_be_backdated(self):
        d = depot()
        d.create_so("Deli", [("YOGURT", 2)], "2026-05-02")
        d.allocate("SO1", "2026-05-02")
        d.receive("YOGURT", 1, "2026-05-04")
        self.assertEqual(code_of(d.ship, "SO1", "2026-05-03"), "INVALID_DATE")
        self.assertEqual(d.sales_order("SO1").lines[0].shipped, 0)

    def test_H64_sales_orders_by_status(self):
        d = depot()
        d.create_so("A", [("YOGURT", 1)], "2026-05-02")
        d.create_so("B", [("YOGURT", 100)], "2026-05-02")
        d.create_so("C", [("YOGURT", 1)], "2026-05-02")
        d.allocate("SO2", "2026-05-02")
        d.ship("SO2", "2026-05-02")
        d.cancel_so("SO3")
        self.assertEqual([s.id for s in d.sales_orders()], ["SO1", "SO2", "SO3"])
        self.assertEqual([s.id for s in d.sales_orders("partial")], ["SO2"])
        self.assertEqual([s.id for s in d.sales_orders("open")], ["SO1"])


if __name__ == "__main__":
    unittest.main()

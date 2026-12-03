import unittest

from depot.errors import DepotError
from depot.models import Allocation, LotQty, SalesOrder, SOLine, empty_store
from depot.service import Depot


def depot() -> Depot:
    d = Depot(empty_store())
    d.add_item("MILK-1", "Milk 1l")
    d.add_item("BOLT-M6", "Hex bolt M6", unit="box")
    d.add_location("VAN", "Delivery van")
    d.receive("MILK-1", 4, "2026-03-01", expires="2026-03-20")  # L1
    d.receive("MILK-1", 4, "2026-03-01", expires="2026-03-10")  # L2
    d.receive("BOLT-M6", 10, "2026-03-01")  # L3
    return d


def code_of(fn, *args, **kwargs) -> str:
    try:
        fn(*args, **kwargs)
    except DepotError as e:
        return e.code
    return "no error"


class CreateTest(unittest.TestCase):
    def test_create_so(self):
        d = depot()
        so = d.create_so(" Corner Cafe ", [("MILK-1", 5), ("BOLT-M6", 2)], "2026-03-02", location="VAN")
        self.assertEqual(so, SalesOrder("SO1", "Corner Cafe", "2026-03-02", "VAN", "open", [SOLine("MILK-1", 5, 0), SOLine("BOLT-M6", 2, 0)]))
        self.assertEqual(d.create_so("Cafe", [("MILK-1", 1)], "2026-03-02").location, "MAIN")

    def test_create_refusals(self):
        d = depot()
        self.assertEqual(code_of(d.create_so, "Cafe", [("TEA", 1)], "2026-03-02"), "NO_SUCH_ITEM")
        self.assertEqual(code_of(d.create_so, "Cafe", [("MILK-1", 1)], "2026-03-02", location="ROOF"), "NO_SUCH_LOCATION")
        self.assertEqual(code_of(d.create_so, "", [("MILK-1", 1)], "2026-03-02"), "INVALID_ARGUMENT")
        self.assertEqual(code_of(d.create_so, "Cafe", [("MILK-1", -1)], "2026-03-02"), "INVALID_ARGUMENT")
        self.assertEqual(code_of(d.create_so, "Cafe", [("MILK-1", 1), ("MILK-1", 1)], "2026-03-02"), "DUPLICATE")
        self.assertEqual(d.sales_orders(), [])


class AllocateTest(unittest.TestCase):
    def test_allocation_reserves_in_pick_order(self):
        d = depot()
        d.create_so("Cafe", [("MILK-1", 6), ("BOLT-M6", 3)], "2026-03-02")
        made = d.allocate("SO1", "2026-03-02")
        self.assertEqual(made, [
            Allocation("SO1", "MILK-1", "L2", "MAIN", 4),
            Allocation("SO1", "MILK-1", "L1", "MAIN", 2),
            Allocation("SO1", "BOLT-M6", "L3", "MAIN", 3),
        ])
        self.assertEqual(d.available("MILK-1", "2026-03-02"), 2)
        self.assertEqual(d.on_hand("MILK-1"), 8)
        self.assertEqual([(b.lot, b.allocated) for b in d.lots("MILK-1")], [("L2", 4), ("L1", 2)])
        self.assertEqual(d.allocate("SO1", "2026-03-02"), [])

    def test_short_stock_allocates_what_there_is_and_tops_up_later(self):
        d = depot()
        d.create_so("Cafe", [("MILK-1", 10)], "2026-03-02")
        self.assertEqual(sum(a.qty for a in d.allocate("SO1", "2026-03-02")), 8)
        d.receive("MILK-1", 5, "2026-03-03")  # L4
        self.assertEqual(d.allocate("SO1", "2026-03-03"), [Allocation("SO1", "MILK-1", "L4", "MAIN", 2)])
        self.assertEqual(sum(a.qty for a in d.allocations("SO1")), 10)

    def test_merged_records_keep_their_first_place(self):
        d = depot()
        d.create_so("Cafe", [("BOLT-M6", 4)], "2026-03-02")
        d.create_so("Shop", [("BOLT-M6", 4)], "2026-03-02")
        d.allocate("SO1", "2026-03-02")
        d.allocate("SO2", "2026-03-02")
        d.data.sales_orders[0].lines[0].qty = 6  # the customer wants more
        d.allocate("SO1", "2026-03-02")
        self.assertEqual(d.allocations(), [Allocation("SO1", "BOLT-M6", "L3", "MAIN", 6), Allocation("SO2", "BOLT-M6", "L3", "MAIN", 4)])

    def test_allocation_only_from_the_order_location_and_unexpired(self):
        d = depot()
        d.create_so("Cafe", [("MILK-1", 8)], "2026-03-02", location="VAN")
        self.assertEqual(d.allocate("SO1", "2026-03-02"), [])
        d.create_so("Shop", [("MILK-1", 8)], "2026-03-11")
        self.assertEqual(d.allocate("SO2", "2026-03-11"), [Allocation("SO2", "MILK-1", "L1", "MAIN", 4)])

    def test_issue_cannot_take_allocated_stock(self):
        d = depot()
        d.create_so("Cafe", [("BOLT-M6", 8)], "2026-03-02")
        d.allocate("SO1", "2026-03-02")
        self.assertEqual(code_of(d.issue, "BOLT-M6", 3, "2026-03-02"), "INSUFFICIENT_STOCK")
        self.assertEqual(d.issue("BOLT-M6", 2, "2026-03-02").qty, -2)


class ShipTest(unittest.TestCase):
    def test_ship_everything_allocated(self):
        d = depot()
        so = d.create_so("Cafe", [("MILK-1", 6), ("BOLT-M6", 3)], "2026-03-02")
        d.allocate("SO1", "2026-03-02")
        moved = d.ship("SO1", "2026-03-03", "van 1")
        self.assertEqual([(m.kind, m.sku, m.qty, m.ref, m.location, m.note) for m in moved],
                         [("ship", "MILK-1", -6, "SO1", "MAIN", "van 1"), ("ship", "BOLT-M6", -3, "SO1", "MAIN", "van 1")])
        self.assertEqual(moved[0].lots, [LotQty("L2", -4), LotQty("L1", -2)])
        self.assertEqual(so.status, "shipped")
        self.assertEqual([ln.shipped for ln in so.lines], [6, 3])
        self.assertEqual(d.allocations(), [])
        self.assertEqual(d.on_hand("MILK-1"), 2)

    def test_partial_ship_then_the_rest(self):
        d = depot()
        so = d.create_so("Cafe", [("MILK-1", 10), ("BOLT-M6", 1)], "2026-03-02")
        d.allocate("SO1", "2026-03-02")
        d.ship("SO1", "2026-03-02")
        self.assertEqual(so.status, "partial")
        self.assertEqual(code_of(d.ship, "SO1", "2026-03-02"), "NOTHING_TO_SHIP")
        d.receive("MILK-1", 2, "2026-03-03")
        self.assertEqual(d.allocate("SO1", "2026-03-03"), [Allocation("SO1", "MILK-1", "L4", "MAIN", 2)])
        self.assertEqual([m.qty for m in d.ship("SO1", "2026-03-03")], [-2])
        self.assertEqual(so.status, "shipped")
        self.assertEqual(code_of(d.allocate, "SO1", "2026-03-03"), "SO_STATE")

    def test_expired_allocations_are_released_not_shipped(self):
        d = depot()
        so = d.create_so("Cafe", [("MILK-1", 6)], "2026-03-02")
        d.allocate("SO1", "2026-03-02")  # L2 4 (expires 03-10), L1 2
        moved = d.ship("SO1", "2026-03-11")
        self.assertEqual(moved[0].lots, [LotQty("L1", -2)])
        self.assertEqual((so.status, so.lines[0].shipped), ("partial", 2))
        self.assertEqual(d.on_hand("MILK-1", location="MAIN"), 6)
        self.assertEqual(d.allocate("SO1", "2026-03-11"), [Allocation("SO1", "MILK-1", "L1", "MAIN", 2)])

    def test_nothing_to_ship_when_everything_expired_changes_nothing(self):
        d = depot()
        d.create_so("Cafe", [("MILK-1", 4)], "2026-03-02")
        d.allocate("SO1", "2026-03-02")  # all from L2
        self.assertEqual(code_of(d.ship, "SO1", "2026-03-11"), "NOTHING_TO_SHIP")
        self.assertEqual(len(d.allocations("SO1")), 1)

    def test_cancel_releases(self):
        d = depot()
        d.create_so("Cafe", [("BOLT-M6", 8)], "2026-03-02")
        d.allocate("SO1", "2026-03-02")
        self.assertEqual(d.cancel_so("SO1").status, "cancelled")
        self.assertEqual(d.available("BOLT-M6", "2026-03-02"), 10)
        for fn, args in [(d.cancel_so, ("SO1",)), (d.allocate, ("SO1", "2026-03-02")), (d.ship, ("SO1", "2026-03-02"))]:
            self.assertEqual(code_of(fn, *args), "SO_STATE")
        self.assertEqual(code_of(d.cancel_so, "SO5"), "NO_SUCH_SO")

    def test_listing_by_status(self):
        d = depot()
        d.create_so("Cafe", [("BOLT-M6", 1)], "2026-03-02")
        d.create_so("Shop", [("BOLT-M6", 1)], "2026-03-02")
        d.cancel_so("SO1")
        self.assertEqual([so.id for so in d.sales_orders("open")], ["SO2"])
        self.assertEqual([so.id for so in d.sales_orders()], ["SO1", "SO2"])


if __name__ == "__main__":
    unittest.main()

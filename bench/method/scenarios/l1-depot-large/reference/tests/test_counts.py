import unittest

from depot.errors import DepotError
from depot.models import Allocation, Count, LotQty, empty_store
from depot.service import Depot


def depot() -> Depot:
    d = Depot(empty_store())
    d.add_item("MILK-1", "Milk 1l")
    d.add_location("VAN", "Delivery van")
    d.receive("MILK-1", 4, "2026-03-01", expires="2026-03-20")  # L1
    d.receive("MILK-1", 4, "2026-03-01", expires="2026-03-05")  # L2
    d.receive("MILK-1", 3, "2026-03-01", location="VAN")  # L3
    return d


class CountTest(unittest.TestCase):
    def test_a_matching_count_records_no_movement(self):
        d = depot()
        c = d.count("MILK-1", "MAIN", 8, "2026-03-02")
        self.assertEqual(c, Count("C1", "MILK-1", "MAIN", "2026-03-02", 8, 8))
        self.assertEqual(c.variance, 0)
        self.assertEqual(len(d.data.movements), 3)
        self.assertEqual(d.counts(), [c])

    def test_found_stock_is_a_new_lot(self):
        d = depot()
        c = d.count("MILK-1", "VAN", 5, "2026-03-02", "recount")
        self.assertEqual(c.variance, 2)
        m = d.data.movements[-1]
        self.assertEqual((m.kind, m.qty, m.location, m.ref, m.note, m.lots), ("count", 2, "VAN", "C1", "recount", [LotQty("L4", 2)]))
        self.assertIsNone(d.data.lots[-1].expires)
        self.assertEqual(d.on_hand("MILK-1", location="VAN"), 5)

    def test_missing_stock_comes_off_expired_lots_first(self):
        d = depot()
        c = d.count("MILK-1", "MAIN", 3, "2026-03-07")
        self.assertEqual(c.variance, -5)
        self.assertEqual(d.data.movements[-1].lots, [LotQty("L2", -4), LotQty("L1", -1)])

    def test_missing_stock_takes_allocations_of_the_newest_order_last_resort(self):
        d = depot()
        d.create_so("Old", [("MILK-1", 3)], "2026-03-02")
        d.create_so("New", [("MILK-1", 3)], "2026-03-02")
        d.allocate("SO1", "2026-03-02")  # L2 3
        d.allocate("SO2", "2026-03-02")  # L2 1, L1 2
        c = d.count("MILK-1", "MAIN", 5, "2026-03-02")  # 8 on hand, 2 free (L1)
        self.assertEqual(c.variance, -3)
        self.assertEqual(d.data.movements[-1].lots, [LotQty("L2", -1), LotQty("L1", -2)])
        self.assertEqual(d.allocations(), [Allocation("SO1", "MILK-1", "L2", "MAIN", 3), Allocation("SO2", "MILK-1", "L1", "MAIN", 2)])

    def test_count_to_zero_drops_every_allocation(self):
        d = depot()
        d.create_so("Old", [("MILK-1", 8)], "2026-03-02")
        d.allocate("SO1", "2026-03-02")
        d.count("MILK-1", "MAIN", 0, "2026-03-02")
        self.assertEqual(d.allocations(), [])
        self.assertEqual(d.on_hand("MILK-1", location="MAIN"), 0)

    def test_refusals(self):
        d = depot()
        for args, code in [
            (("TEA", "MAIN", 1, "2026-03-02"), "NO_SUCH_ITEM"),
            (("MILK-1", "ROOF", 1, "2026-03-02"), "NO_SUCH_LOCATION"),
            (("MILK-1", "MAIN", -1, "2026-03-02"), "INVALID_ARGUMENT"),
            (("MILK-1", "MAIN", 1.5, "2026-03-02"), "INVALID_ARGUMENT"),
            (("MILK-1", "MAIN", 1, "2026-02-27"), "INVALID_DATE"),
        ]:
            with self.assertRaises(DepotError) as cm:
                d.count(*args)
            self.assertEqual(cm.exception.code, code, args)
        self.assertEqual(d.counts(), [])
        self.assertEqual(d.count("MILK-1", "MAIN", 1, "2026-03-02").id, "C1")

    def test_counts_by_item(self):
        d = depot()
        d.add_item("TEA-1", "Tea")
        d.count("MILK-1", "MAIN", 8, "2026-03-02")
        d.count("TEA-1", "MAIN", 0, "2026-03-02")
        d.count("MILK-1", "VAN", 3, "2026-03-02")
        self.assertEqual([c.id for c in d.counts("MILK-1")], ["C1", "C3"])


if __name__ == "__main__":
    unittest.main()

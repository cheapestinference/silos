import unittest

from depot.errors import DepotError
from depot.models import LotQty, Transfer, empty_store
from depot.service import Depot


def depot() -> Depot:
    d = Depot(empty_store())
    d.add_item("MILK-1", "Milk 1l")
    d.add_location("VAN", "Delivery van")
    d.receive("MILK-1", 4, "2026-03-01", expires="2026-03-20")  # L1
    d.receive("MILK-1", 4, "2026-03-01", expires="2026-03-10")  # L2
    d.receive("MILK-1", 4, "2026-03-01")  # L3
    return d


class TransfersTest(unittest.TestCase):
    def test_a_transfer_moves_lots_in_pick_order(self):
        d = depot()
        t = d.transfer("MILK-1", 6, "MAIN", "VAN", "2026-03-02", "morning round")
        self.assertEqual(t, Transfer("T1", "MILK-1", 6, "MAIN", "VAN", "2026-03-02", [LotQty("L2", 4), LotQty("L1", 2)]))
        self.assertEqual(d.on_hand("MILK-1", location="MAIN"), 6)
        self.assertEqual(d.on_hand("MILK-1", location="VAN"), 6)
        self.assertEqual(d.on_hand("MILK-1"), 12)
        self.assertEqual([(b.lot, b.location, b.qty, b.expires) for b in d.lots("MILK-1", "VAN")],
                         [("L2", "VAN", 4, "2026-03-10"), ("L1", "VAN", 2, "2026-03-20")])

    def test_a_transfer_records_two_movements(self):
        d = depot()
        d.transfer("MILK-1", 5, "MAIN", "VAN", "2026-03-02")
        out, into = d.history("MILK-1")[-2:]
        self.assertEqual((out.id, out.kind, out.qty, out.location, out.ref), ("M4", "transfer-out", -5, "MAIN", "T1"))
        self.assertEqual((into.id, into.kind, into.qty, into.location, into.ref), ("M5", "transfer-in", 5, "VAN", "T1"))
        self.assertEqual(out.lots, [LotQty("L2", -4), LotQty("L1", -1)])
        self.assertEqual(into.lots, [LotQty("L2", 4), LotQty("L1", 1)])
        self.assertEqual(d.transfer("MILK-1", 1, "VAN", "MAIN", "2026-03-03").id, "T2")

    def test_expired_lots_stay_behind(self):
        d = depot()
        t = d.transfer("MILK-1", 5, "MAIN", "VAN", "2026-03-11")
        self.assertEqual(t.lots, [LotQty("L1", 4), LotQty("L3", 1)])
        with self.assertRaises(DepotError) as cm:
            d.transfer("MILK-1", 4, "MAIN", "VAN", "2026-03-11")
        self.assertEqual(cm.exception.code, "INSUFFICIENT_STOCK")

    def test_refusals(self):
        d = depot()
        cases = [
            (("MILK-1", 1, "MAIN", "MAIN", "2026-03-02"), "SAME_LOCATION"),
            (("MILK-1", 1, "MAIN", "ROOF", "2026-03-02"), "NO_SUCH_LOCATION"),
            (("MILK-1", 1, "ROOF", "MAIN", "2026-03-02"), "NO_SUCH_LOCATION"),
            (("CHEESE", 1, "MAIN", "VAN", "2026-03-02"), "NO_SUCH_ITEM"),
            (("MILK-1", 0, "MAIN", "VAN", "2026-03-02"), "INVALID_ARGUMENT"),
            (("MILK-1", 13, "MAIN", "VAN", "2026-03-02"), "INSUFFICIENT_STOCK"),
            (("MILK-1", 1, "MAIN", "VAN", "2026-02-28"), "INVALID_DATE"),
            (("MILK-1", 1, "MAIN", "VAN", "tomorrow"), "INVALID_DATE"),
        ]
        for args, code in cases:
            with self.assertRaises(DepotError) as cm:
                d.transfer(*args)
            self.assertEqual(cm.exception.code, code, args)
        self.assertEqual(len(d.data.movements), 3)
        self.assertEqual(d.data.next_transfer, 1)

    def test_check_order(self):
        d = depot()
        with self.assertRaises(DepotError) as cm:
            d.transfer("MILK-1", 0, "MAIN", "MAIN", "2026-03-02")
        self.assertEqual(cm.exception.code, "INVALID_ARGUMENT")
        with self.assertRaises(DepotError) as cm:
            d.transfer("MILK-1", 99, "MAIN", "VAN", "2026-02-01")
        self.assertEqual(cm.exception.code, "INVALID_DATE")

    def test_allocated_stock_does_not_move(self):
        d = depot()
        so = d.create_so("Cafe", [("MILK-1", 10)], "2026-03-02")
        d.allocate(so.id, "2026-03-02")
        t = d.transfer("MILK-1", 2, "MAIN", "VAN", "2026-03-02")
        self.assertEqual(t.lots, [LotQty("L3", 2)])
        with self.assertRaises(DepotError) as cm:
            d.transfer("MILK-1", 1, "MAIN", "VAN", "2026-03-02")
        self.assertEqual(cm.exception.code, "INSUFFICIENT_STOCK")


if __name__ == "__main__":
    unittest.main()

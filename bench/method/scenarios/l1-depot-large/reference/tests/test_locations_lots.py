import unittest

from depot.errors import DepotError
from depot.models import Location, Lot, LotBalance, LotQty, empty_store
from depot.service import Depot


def depot() -> Depot:
    d = Depot(empty_store())
    d.add_item("MILK-1", "Milk 1l", unit="each")
    d.add_item("BOLT-M6", "Hex bolt M6", unit="box", reorder_point=20)
    d.add_location("VAN", "Delivery van")
    d.add_location("B2", "Back shelf")
    return d


class LocationsTest(unittest.TestCase):
    def test_a_new_store_has_main(self):
        d = Depot(empty_store())
        self.assertEqual(d.locations(), [Location("MAIN", "Main")])
        self.assertEqual(d.location("MAIN").name, "Main")

    def test_locations_are_listed_by_code(self):
        self.assertEqual([loc.code for loc in depot().locations()], ["B2", "MAIN", "VAN"])

    def test_bad_locations_are_refused(self):
        d = depot()
        for code, name in [("van", "x"), ("1A", "x"), ("TOO-LONG-CODE", "x"), ("", "x"), ("DOCK", "  ")]:
            with self.assertRaises(DepotError) as cm:
                d.add_location(code, name)
            self.assertEqual(cm.exception.code, "INVALID_ARGUMENT", code)
        with self.assertRaises(DepotError) as cm:
            d.add_location("VAN", "Second van")
        self.assertEqual(cm.exception.code, "DUPLICATE")
        self.assertEqual(d.add_location("DOCK", "  Loading dock ").name, "Loading dock")

    def test_unknown_location(self):
        d = depot()
        with self.assertRaises(DepotError) as cm:
            d.receive("MILK-1", 1, "2026-03-01", location="ROOF")
        self.assertEqual(cm.exception.code, "NO_SUCH_LOCATION")
        with self.assertRaises(DepotError) as cm:
            d.on_hand("MILK-1", location="ROOF")
        self.assertEqual(cm.exception.code, "NO_SUCH_LOCATION")

    def test_on_hand_per_location(self):
        d = depot()
        d.receive("BOLT-M6", 10, "2026-03-01")
        d.receive("BOLT-M6", 4, "2026-03-02", location="VAN")
        d.issue("BOLT-M6", 1, "2026-03-03", location="VAN")
        self.assertEqual(d.on_hand("BOLT-M6"), 13)
        self.assertEqual(d.on_hand("BOLT-M6", location="MAIN"), 10)
        self.assertEqual(d.on_hand("BOLT-M6", location="VAN"), 3)
        self.assertEqual(d.on_hand("BOLT-M6", "2026-03-02", location="VAN"), 4)
        self.assertEqual(d.on_hand("BOLT-M6", location="B2"), 0)


class LotsTest(unittest.TestCase):
    def test_every_receipt_is_a_new_lot(self):
        d = depot()
        m1 = d.receive("MILK-1", 6, "2026-03-01", expires="2026-03-10")
        m2 = d.receive("MILK-1", 6, "2026-03-02")
        self.assertEqual(m1.lots, [LotQty("L1", 6)])
        self.assertEqual(m2.lots, [LotQty("L2", 6)])
        self.assertEqual(d.data.lots, [Lot("L1", "MILK-1", "2026-03-01", "2026-03-10"), Lot("L2", "MILK-1", "2026-03-02", None)])
        self.assertEqual((m1.location, m1.ref), ("MAIN", ""))

    def test_an_expiry_before_today_is_refused(self):
        d = depot()
        with self.assertRaises(DepotError) as cm:
            d.receive("MILK-1", 6, "2026-03-05", expires="2026-03-04")
        self.assertEqual(cm.exception.code, "INVALID_DATE")
        self.assertEqual(d.receive("MILK-1", 6, "2026-03-05", expires="2026-03-05").lots[0].lot, "L1")
        with self.assertRaises(DepotError) as cm:
            d.receive("MILK-1", 6, "2026-03-05", expires="soon")
        self.assertEqual(cm.exception.code, "INVALID_DATE")

    def test_lots_lists_stock_in_pick_order(self):
        d = depot()
        d.receive("MILK-1", 5, "2026-03-01")  # L1, no expiry
        d.receive("MILK-1", 5, "2026-03-01", expires="2026-03-20")  # L2
        d.receive("MILK-1", 5, "2026-03-02", expires="2026-03-12")  # L3
        d.receive("MILK-1", 5, "2026-03-02", expires="2026-03-12", location="VAN")  # L4
        d.receive("MILK-1", 5, "2026-03-03", expires="2026-03-12")  # L5
        self.assertEqual(
            [(b.lot, b.location) for b in d.lots("MILK-1")],
            [("L3", "MAIN"), ("L4", "VAN"), ("L5", "MAIN"), ("L2", "MAIN"), ("L1", "MAIN")],
        )
        self.assertEqual([b.lot for b in d.lots("MILK-1", "VAN")], ["L4"])
        self.assertEqual(d.lots("MILK-1", "MAIN")[0], LotBalance("L3", "MILK-1", "MAIN", "2026-03-12", 5, 0))

    def test_empty_lots_are_not_listed(self):
        d = depot()
        d.receive("BOLT-M6", 3, "2026-03-01")
        d.receive("BOLT-M6", 3, "2026-03-01")
        d.issue("BOLT-M6", 3, "2026-03-02")
        self.assertEqual([b.lot for b in d.lots("BOLT-M6")], ["L2"])
        self.assertEqual(d.lots("MILK-1"), [])

    def test_issue_takes_the_earliest_expiry_first_across_lots(self):
        d = depot()
        d.receive("MILK-1", 4, "2026-03-01", expires="2026-03-20")
        d.receive("MILK-1", 4, "2026-03-01", expires="2026-03-10")
        d.receive("MILK-1", 4, "2026-03-01")
        m = d.issue("MILK-1", 6, "2026-03-02")
        self.assertEqual(m.qty, -6)
        self.assertEqual(m.lots, [LotQty("L2", -4), LotQty("L1", -2)])
        self.assertEqual([(b.lot, b.qty) for b in d.lots("MILK-1")], [("L1", 2), ("L3", 4)])

    def test_issue_skips_expired_lots(self):
        d = depot()
        d.receive("MILK-1", 4, "2026-03-01", expires="2026-03-05")
        d.receive("MILK-1", 4, "2026-03-01")
        self.assertEqual(d.issue("MILK-1", 1, "2026-03-05").lots, [LotQty("L1", -1)])  # usable on its expiry day
        m = d.issue("MILK-1", 2, "2026-03-06")
        self.assertEqual(m.lots, [LotQty("L2", -2)])
        with self.assertRaises(DepotError) as cm:
            d.issue("MILK-1", 3, "2026-03-07")
        self.assertEqual(cm.exception.code, "INSUFFICIENT_STOCK")

    def test_issue_only_takes_from_its_location(self):
        d = depot()
        d.receive("BOLT-M6", 4, "2026-03-01", location="VAN")
        with self.assertRaises(DepotError) as cm:
            d.issue("BOLT-M6", 1, "2026-03-02")
        self.assertEqual(cm.exception.code, "INSUFFICIENT_STOCK")
        self.assertEqual(d.issue("BOLT-M6", 4, "2026-03-02", location="VAN").location, "VAN")

    def test_available_excludes_expired_lots(self):
        d = depot()
        d.receive("MILK-1", 4, "2026-03-01", expires="2026-03-05")
        d.receive("MILK-1", 2, "2026-03-01", location="VAN")
        self.assertEqual(d.available("MILK-1", "2026-03-05"), 6)
        self.assertEqual(d.available("MILK-1", "2026-03-06"), 2)
        self.assertEqual(d.available("MILK-1", "2026-03-06", location="MAIN"), 0)
        self.assertEqual(d.on_hand("MILK-1"), 6)

    def test_adjust_up_makes_a_lot_and_down_takes_expired_first(self):
        d = depot()
        d.receive("MILK-1", 3, "2026-03-01")
        d.receive("MILK-1", 3, "2026-03-01", expires="2026-03-03")
        up = d.adjust("MILK-1", 2, "2026-03-04", "found behind the fridge", location="VAN")
        self.assertEqual((up.lots, up.location), ([LotQty("L3", 2)], "VAN"))
        self.assertIsNone(d.data.lots[2].expires)
        down = d.adjust("MILK-1", -4, "2026-03-05", "spoiled")
        self.assertEqual(down.lots, [LotQty("L2", -3), LotQty("L1", -1)])
        with self.assertRaises(DepotError) as cm:
            d.adjust("MILK-1", -3, "2026-03-05", "lost")
        self.assertEqual(cm.exception.code, "INSUFFICIENT_STOCK")

    def test_movements_record_location_lots_and_ref(self):
        d = depot()
        m = d.receive("BOLT-M6", 10, "2026-03-01", "first", location="B2")
        self.assertEqual((m.id, m.kind, m.qty, m.on, m.note, m.location, m.ref), ("M1", "receive", 10, "2026-03-01", "first", "B2", ""))
        self.assertEqual(sum(p.qty for p in m.lots), m.qty)


if __name__ == "__main__":
    unittest.main()

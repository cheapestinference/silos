import unittest

from depot.errors import DepotError
from depot.models import empty_store
from depot.service import Depot


def depot() -> Depot:
    d = Depot(empty_store())
    d.add_item("BOLT-M6", "Hex bolt M6", unit="box", reorder_point=20)
    d.add_item("GLUE-1", "Wood glue")
    return d


class ItemsTest(unittest.TestCase):
    def test_items_are_listed_by_sku(self):
        d = depot()
        d.add_item("AXLE-2", "Axle")
        self.assertEqual([i.sku for i in d.items()], ["AXLE-2", "BOLT-M6", "GLUE-1"])
        self.assertEqual(d.item("GLUE-1").unit, "each")

    def test_bad_items_are_refused(self):
        d = depot()
        for sku, name, unit in [("bolt", "x", "each"), ("B", "x", "each"), ("NUT-1", " ", "each"), ("NUT-1", "Nut", "Box")]:
            with self.assertRaises(DepotError) as cm:
                d.add_item(sku, name, unit)
            self.assertEqual(cm.exception.code, "INVALID_ARGUMENT", (sku, name, unit))
        with self.assertRaises(DepotError) as cm:
            d.add_item("GLUE-1", "Glue again")
        self.assertEqual(cm.exception.code, "DUPLICATE")

    def test_unknown_item(self):
        with self.assertRaises(DepotError) as cm:
            depot().receive("NOPE", 1, "2026-03-01")
        self.assertEqual(cm.exception.code, "NO_SUCH_ITEM")


class MovementsTest(unittest.TestCase):
    def test_receive_and_issue_change_the_stock(self):
        d = depot()
        m = d.receive("BOLT-M6", 50, "2026-03-01", "first delivery")
        self.assertEqual((m.id, m.kind, m.qty, m.on, m.note), ("M1", "receive", 50, "2026-03-01", "first delivery"))
        i = d.issue("BOLT-M6", 35, "2026-03-04")
        self.assertEqual((i.id, i.kind, i.qty), ("M2", "issue", -35))
        self.assertEqual(d.on_hand("BOLT-M6"), 15)
        self.assertEqual(d.on_hand("GLUE-1"), 0)

    def test_an_issue_never_takes_more_than_is_on_hand(self):
        d = depot()
        d.receive("BOLT-M6", 5, "2026-03-01")
        with self.assertRaises(DepotError) as cm:
            d.issue("BOLT-M6", 6, "2026-03-02")
        self.assertEqual(cm.exception.code, "INSUFFICIENT_STOCK")
        self.assertEqual(d.on_hand("BOLT-M6"), 5)

    def test_quantities_must_be_positive_whole_numbers(self):
        d = depot()
        for qty in (0, -3, 2.5, True, "4"):
            with self.assertRaises(DepotError) as cm:
                d.receive("BOLT-M6", qty, "2026-03-01")
            self.assertEqual(cm.exception.code, "INVALID_ARGUMENT", qty)

    def test_adjust_needs_a_reason_and_never_goes_below_zero(self):
        d = depot()
        d.receive("GLUE-1", 4, "2026-03-01")
        m = d.adjust("GLUE-1", -1, "2026-03-02", "leaked")
        self.assertEqual((m.kind, m.qty, m.note), ("adjust", -1, "leaked"))
        self.assertEqual(d.adjust("GLUE-1", 2, "2026-03-02", "found").qty, 2)
        with self.assertRaises(DepotError) as cm:
            d.adjust("GLUE-1", -6, "2026-03-03", "lost")
        self.assertEqual(cm.exception.code, "INSUFFICIENT_STOCK")
        with self.assertRaises(DepotError) as cm:
            d.adjust("GLUE-1", -1, "2026-03-03", "  ")
        self.assertEqual(cm.exception.code, "INVALID_ARGUMENT")

    def test_movements_are_recorded_in_date_order(self):
        d = depot()
        d.receive("BOLT-M6", 10, "2026-03-05")
        d.receive("BOLT-M6", 10, "2026-03-05")
        with self.assertRaises(DepotError) as cm:
            d.issue("BOLT-M6", 1, "2026-03-04")
        self.assertEqual(cm.exception.code, "INVALID_DATE")
        d.receive("GLUE-1", 1, "2026-03-01")  # another item keeps its own order

    def test_on_hand_as_of_a_past_day_and_history(self):
        d = depot()
        d.receive("BOLT-M6", 10, "2026-03-01")
        d.issue("BOLT-M6", 4, "2026-03-03")
        d.receive("BOLT-M6", 1, "2026-03-05")
        self.assertEqual(d.on_hand("BOLT-M6", "2026-02-28"), 0)
        self.assertEqual(d.on_hand("BOLT-M6", "2026-03-02"), 10)
        self.assertEqual(d.on_hand("BOLT-M6", "2026-03-03"), 6)
        self.assertEqual(d.on_hand("BOLT-M6"), 7)
        self.assertEqual([m.id for m in d.history("BOLT-M6")], ["M1", "M2", "M3"])

    def test_journal_lists_every_item_by_day(self):
        d = depot()
        d.receive("GLUE-1", 3, "2026-03-02")
        d.receive("BOLT-M6", 10, "2026-03-01")
        d.issue("GLUE-1", 1, "2026-03-04")
        self.assertEqual([m.id for m in d.journal()], ["M2", "M1", "M3"])
        self.assertEqual([m.id for m in d.journal(since="2026-03-02", until="2026-03-03")], ["M1"])
        self.assertEqual([m.id for m in d.journal(until="2026-03-04")], ["M2", "M1", "M3"])
        self.assertEqual([m.id for m in d.journal(since="2026-03-04", until="2026-03-04")], ["M3"])
        with self.assertRaises(DepotError) as cm:
            d.journal(since="2026-03-05", until="2026-03-01")
        self.assertEqual(cm.exception.code, "INVALID_ARGUMENT")

    def test_rename_and_search(self):
        d = depot()
        self.assertEqual(d.rename_item("GLUE-1", " PVA glue ").name, "PVA glue")
        self.assertEqual([i.sku for i in d.search("glue")], ["GLUE-1"])
        self.assertEqual([i.sku for i in d.search("m6")], ["BOLT-M6"])
        self.assertEqual(d.search("anchor"), [])

    def test_low_stock_lists_items_at_or_below_their_reorder_point(self):
        d = depot()
        d.receive("BOLT-M6", 20, "2026-03-01")
        self.assertEqual([(i.sku, n) for i, n in d.low_stock()], [("BOLT-M6", 20)])
        d.receive("BOLT-M6", 1, "2026-03-02")
        self.assertEqual(d.low_stock(), [])
        d.set_reorder_point("GLUE-1", 3)
        self.assertEqual([(i.sku, n) for i, n in d.low_stock()], [("GLUE-1", 0)])


if __name__ == "__main__":
    unittest.main()

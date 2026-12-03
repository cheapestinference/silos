import unittest

from depot.errors import DepotError
from depot.models import LotQty, POLine, PurchaseOrder, empty_store
from depot.service import Depot


def depot() -> Depot:
    d = Depot(empty_store())
    d.add_item("BOLT-M6", "Hex bolt M6", unit="box")
    d.add_item("MILK-1", "Milk 1l")
    d.add_location("B2", "Back shelf")
    return d


def code_of(fn, *args, **kwargs) -> str:
    try:
        fn(*args, **kwargs)
    except DepotError as e:
        return e.code
    return "no error"


class CreateTest(unittest.TestCase):
    def test_create_po(self):
        d = depot()
        po = d.create_po(" Acme Supply ", [("BOLT-M6", 10), ("MILK-1", 24)], "2026-03-01")
        self.assertEqual(po, PurchaseOrder("PO1", "Acme Supply", "2026-03-01", "open", [POLine("BOLT-M6", 10, 0), POLine("MILK-1", 24, 0)]))
        self.assertEqual(d.create_po("Acme", [("MILK-1", 1)], "2026-03-01").id, "PO2")
        self.assertEqual(d.on_order("BOLT-M6"), 10)
        self.assertEqual(d.on_order("MILK-1"), 25)

    def test_create_refusals(self):
        d = depot()
        self.assertEqual(code_of(d.create_po, "Acme", [("NUT-1", 1)], "2026-03-01"), "NO_SUCH_ITEM")
        self.assertEqual(code_of(d.create_po, " ", [("MILK-1", 1)], "2026-03-01"), "INVALID_ARGUMENT")
        self.assertEqual(code_of(d.create_po, "Acme", [], "2026-03-01"), "INVALID_ARGUMENT")
        self.assertEqual(code_of(d.create_po, "Acme", [("MILK-1", 0)], "2026-03-01"), "INVALID_ARGUMENT")
        self.assertEqual(code_of(d.create_po, "Acme", [("MILK-1", 1), ("MILK-1", 2)], "2026-03-01"), "DUPLICATE")
        self.assertEqual(code_of(d.create_po, "Acme", [("MILK-1", 1)], "2026-3-1"), "INVALID_DATE")
        self.assertEqual(code_of(d.create_po, " ", [("NUT-1", 1)], "2026-03-01"), "NO_SUCH_ITEM")
        self.assertEqual(d.purchase_orders(), [])
        self.assertEqual(d.data.next_po, 1)


class ReceiveTest(unittest.TestCase):
    def test_partial_then_full_receipt(self):
        d = depot()
        po = d.create_po("Acme", [("BOLT-M6", 10), ("MILK-1", 6)], "2026-03-01")
        m = d.receive_po("PO1", "BOLT-M6", 4, "2026-03-03", location="B2")
        self.assertEqual((m.kind, m.qty, m.ref, m.location, m.lots), ("receive", 4, "PO1", "B2", [LotQty("L1", 4)]))
        self.assertEqual(po.status, "partial")
        self.assertEqual(po.lines[0].received, 4)
        self.assertEqual(d.on_order("BOLT-M6"), 6)
        d.receive_po("PO1", "BOLT-M6", 6, "2026-03-04")
        self.assertEqual(po.status, "partial")
        d.receive_po("PO1", "MILK-1", 6, "2026-03-04", expires="2026-03-14")
        self.assertEqual(po.status, "received")
        self.assertEqual(d.on_order("BOLT-M6"), 0)
        self.assertEqual(d.on_hand("BOLT-M6"), 10)
        self.assertEqual(d.lots("MILK-1")[0].expires, "2026-03-14")

    def test_receipt_refusals(self):
        d = depot()
        d.create_po("Acme", [("BOLT-M6", 10)], "2026-03-01")
        self.assertEqual(code_of(d.receive_po, "PO9", "BOLT-M6", 1, "2026-03-02"), "NO_SUCH_PO")
        self.assertEqual(code_of(d.receive_po, "PO1", "MILK-1", 1, "2026-03-02"), "NOT_ON_PO")
        self.assertEqual(code_of(d.receive_po, "PO1", "BOLT-M6", 0, "2026-03-02"), "INVALID_ARGUMENT")
        self.assertEqual(code_of(d.receive_po, "PO1", "BOLT-M6", 11, "2026-03-02"), "OVER_RECEIPT")
        self.assertEqual(code_of(d.receive_po, "PO1", "BOLT-M6", 1, "2026-03-02", location="ROOF"), "NO_SUCH_LOCATION")
        self.assertEqual(code_of(d.receive_po, "PO1", "BOLT-M6", 1, "2026-03-02", expires="2026-03-01"), "INVALID_DATE")
        d.receive_po("PO1", "BOLT-M6", 10, "2026-03-02")
        self.assertEqual(code_of(d.receive_po, "PO1", "BOLT-M6", 1, "2026-03-02"), "PO_STATE")
        self.assertEqual(code_of(d.receive_po, "PO1", "BOLT-M6", 1, "2026-03-01"), "PO_STATE")

    def test_a_receipt_cannot_be_backdated(self):
        d = depot()
        d.create_po("Acme", [("BOLT-M6", 10)], "2026-03-01")
        d.receive("BOLT-M6", 1, "2026-03-05")
        self.assertEqual(code_of(d.receive_po, "PO1", "BOLT-M6", 1, "2026-03-04"), "INVALID_DATE")
        self.assertEqual(d.purchase_order("PO1").status, "open")


class LifecycleTest(unittest.TestCase):
    def test_close_and_cancel(self):
        d = depot()
        d.create_po("Acme", [("BOLT-M6", 10)], "2026-03-01")
        d.create_po("Acme", [("BOLT-M6", 5)], "2026-03-01")
        self.assertEqual(code_of(d.close_po, "PO1"), "PO_STATE")
        d.receive_po("PO1", "BOLT-M6", 3, "2026-03-02")
        self.assertEqual(code_of(d.cancel_po, "PO1"), "PO_STATE")
        self.assertEqual(d.close_po("PO1").status, "closed")
        self.assertEqual(d.cancel_po("PO2").status, "cancelled")
        self.assertEqual(d.on_order("BOLT-M6"), 0)
        self.assertEqual(code_of(d.receive_po, "PO1", "BOLT-M6", 1, "2026-03-03"), "PO_STATE")
        self.assertEqual(code_of(d.cancel_po, "PO2"), "PO_STATE")
        self.assertEqual(code_of(d.close_po, "PO7"), "NO_SUCH_PO")

    def test_listing_by_status(self):
        d = depot()
        for _ in range(11):
            d.create_po("Acme", [("MILK-1", 1)], "2026-03-01")
        d.receive_po("PO10", "MILK-1", 1, "2026-03-02")
        self.assertEqual([po.id for po in d.purchase_orders()][-3:], ["PO9", "PO10", "PO11"])
        self.assertEqual([po.id for po in d.purchase_orders("received")], ["PO10"])
        self.assertEqual(code_of(d.purchase_orders, "lost"), "INVALID_ARGUMENT")


if __name__ == "__main__":
    unittest.main()

# Hidden fail-to-pass tests: purchase orders, partial receipts, on order.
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


def depot():
    d = Depot(empty_store())
    d.add_item("SOAP-1", "Hand soap", unit="box")
    d.add_item("TAPE-50", "Packing tape", unit="roll")
    d.add_item("YEAST-5", "Dry yeast")
    d.add_location("SHOP", "Shop floor")
    return d


class PurchasingTest(unittest.TestCase):
    def test_H27_create_po_shape(self):
        d = depot()
        po = d.create_po("  Northwind ", [("TAPE-50", 12), ("SOAP-1", 5)], "2026-04-01")
        self.assertEqual((po.id, po.supplier, po.created, po.status), ("PO1", "Northwind", "2026-04-01", "open"))
        self.assertEqual([(l.sku, l.ordered, l.received) for l in po.lines], [("TAPE-50", 12, 0), ("SOAP-1", 5, 0)])
        self.assertIs(d.purchase_order("PO1"), po)

    def test_H28_po_ids_count_up(self):
        d = depot()
        d.create_po("A", [("SOAP-1", 1)], "2026-04-01")
        d.create_po("B", [("SOAP-1", 1)], "2026-04-01")
        self.assertEqual(d.create_po("C", [("SOAP-1", 1)], "2026-04-01").id, "PO3")

    def test_H29_create_po_refusals(self):
        d = depot()
        self.assertEqual(code_of(d.create_po, "A", [("SOAP-1", 1), ("GLUE", 1)], "2026-04-01"), "NO_SUCH_ITEM")
        self.assertEqual(code_of(d.create_po, "", [("SOAP-1", 1)], "2026-04-01"), "INVALID_ARGUMENT")
        self.assertEqual(code_of(d.create_po, "A", [], "2026-04-01"), "INVALID_ARGUMENT")
        self.assertEqual(code_of(d.create_po, "A", [("SOAP-1", 0)], "2026-04-01"), "INVALID_ARGUMENT")
        self.assertEqual(code_of(d.create_po, "A", [("SOAP-1", 2.5)], "2026-04-01"), "INVALID_ARGUMENT")
        self.assertEqual(code_of(d.create_po, "A", [("SOAP-1", 1), ("TAPE-50", 1), ("SOAP-1", 2)], "2026-04-01"), "DUPLICATE")
        self.assertEqual(code_of(d.create_po, "A", [("SOAP-1", 1)], "2026-04-31"), "INVALID_DATE")
        self.assertEqual(d.purchase_orders(), [])

    def test_H30_unknown_sku_before_blank_supplier(self):
        d = depot()
        self.assertEqual(code_of(d.create_po, "  ", [("GLUE", 1)], "2026-04-01"), "NO_SUCH_ITEM")

    def test_H31_receive_po_records_a_lot_and_ref(self):
        d = depot()
        d.create_po("A", [("SOAP-1", 10)], "2026-04-01")
        d.receive("TAPE-50", 1, "2026-04-01")  # L1
        m = d.receive_po("PO1", "SOAP-1", 4, "2026-04-03", location="SHOP", expires="2026-12-31", note="box 1")
        self.assertEqual((m.kind, m.qty, m.ref, m.location, m.note), ("receive", 4, "PO1", "SHOP", "box 1"))
        self.assertEqual([(p.lot, p.qty) for p in m.lots], [("L2", 4)])
        self.assertEqual(d.lots("SOAP-1")[0].expires, "2026-12-31")
        self.assertEqual(d.on_hand("SOAP-1", location="SHOP"), 4)

    def test_H32_status_open_partial_received(self):
        d = depot()
        po = d.create_po("A", [("SOAP-1", 10), ("TAPE-50", 2)], "2026-04-01")
        d.receive_po("PO1", "TAPE-50", 2, "2026-04-02")
        self.assertEqual(po.status, "partial")
        d.receive_po("PO1", "SOAP-1", 9, "2026-04-03")
        self.assertEqual(po.status, "partial")
        d.receive_po("PO1", "SOAP-1", 1, "2026-04-04")
        self.assertEqual(po.status, "received")
        self.assertEqual([l.received for l in po.lines], [10, 2])

    def test_H33_over_receipt(self):
        d = depot()
        d.create_po("A", [("SOAP-1", 10)], "2026-04-01")
        d.receive_po("PO1", "SOAP-1", 6, "2026-04-02")
        self.assertEqual(code_of(d.receive_po, "PO1", "SOAP-1", 5, "2026-04-03"), "OVER_RECEIPT")
        self.assertEqual(d.receive_po("PO1", "SOAP-1", 4, "2026-04-03").qty, 4)
        self.assertEqual(d.on_hand("SOAP-1"), 10)

    def test_H34_not_on_po_and_no_such_po(self):
        d = depot()
        d.create_po("A", [("SOAP-1", 10)], "2026-04-01")
        self.assertEqual(code_of(d.receive_po, "PO1", "TAPE-50", 1, "2026-04-02"), "NOT_ON_PO")
        self.assertEqual(code_of(d.receive_po, "PO2", "SOAP-1", 1, "2026-04-02"), "NO_SUCH_PO")
        self.assertEqual(code_of(d.purchase_order, "PO2"), "NO_SUCH_PO")

    def test_H35_received_po_refuses_more(self):
        d = depot()
        d.create_po("A", [("SOAP-1", 2)], "2026-04-01")
        d.receive_po("PO1", "SOAP-1", 2, "2026-04-02")
        self.assertEqual(code_of(d.receive_po, "PO1", "SOAP-1", 1, "2026-04-02"), "PO_STATE")

    def test_H36_close_only_partial(self):
        d = depot()
        po = d.create_po("A", [("SOAP-1", 5)], "2026-04-01")
        self.assertEqual(code_of(d.close_po, "PO1"), "PO_STATE")
        d.receive_po("PO1", "SOAP-1", 2, "2026-04-02")
        self.assertEqual(d.close_po("PO1").status, "closed")
        self.assertEqual(po.status, "closed")
        self.assertEqual(code_of(d.receive_po, "PO1", "SOAP-1", 1, "2026-04-03"), "PO_STATE")
        self.assertEqual(code_of(d.close_po, "PO1"), "PO_STATE")

    def test_H37_cancel_only_open(self):
        d = depot()
        d.create_po("A", [("SOAP-1", 5)], "2026-04-01")
        d.create_po("B", [("SOAP-1", 5)], "2026-04-01")
        self.assertEqual(d.cancel_po("PO1").status, "cancelled")
        d.receive_po("PO2", "SOAP-1", 1, "2026-04-02")
        self.assertEqual(code_of(d.cancel_po, "PO2"), "PO_STATE")
        self.assertEqual(code_of(d.receive_po, "PO1", "SOAP-1", 1, "2026-04-02"), "PO_STATE")

    def test_H38_on_order_counts_open_and_partial_only(self):
        d = depot()
        d.create_po("A", [("SOAP-1", 5), ("TAPE-50", 3)], "2026-04-01")
        d.create_po("B", [("SOAP-1", 7)], "2026-04-01")
        d.create_po("C", [("SOAP-1", 100)], "2026-04-01")
        d.receive_po("PO1", "SOAP-1", 2, "2026-04-02")
        self.assertEqual(d.on_order("SOAP-1"), 3 + 7 + 100)
        d.cancel_po("PO3")
        d.receive_po("PO2", "SOAP-1", 1, "2026-04-02")
        d.close_po("PO2")
        self.assertEqual(d.on_order("SOAP-1"), 3)
        self.assertEqual(d.on_order("TAPE-50"), 3)
        self.assertEqual(d.on_order("YEAST-5"), 0)

    def test_H39_purchase_orders_by_number_and_status(self):
        d = depot()
        for i in range(12):
            d.create_po("A", [("SOAP-1", 1)], "2026-04-01")
        d.cancel_po("PO2")
        d.cancel_po("PO11")
        self.assertEqual([p.id for p in d.purchase_orders("cancelled")], ["PO2", "PO11"])
        self.assertEqual(len(d.purchase_orders("open")), 10)
        self.assertEqual(d.purchase_orders()[9].id, "PO10")

    def test_H40_receipt_check_order(self):
        d = depot()
        d.create_po("A", [("SOAP-1", 5)], "2026-04-01")
        self.assertEqual(code_of(d.receive_po, "PO9", "SOAP-1", 1, "2026-04-02", location="ATTIC"), "NO_SUCH_PO")
        self.assertEqual(code_of(d.receive_po, "PO1", "TAPE-50", 1, "2026-04-02", location="ATTIC"), "NO_SUCH_LOCATION")
        self.assertEqual(code_of(d.receive_po, "PO1", "SOAP-1", 9, "2026-04-02", expires="2026-04-01"), "INVALID_DATE")
        self.assertEqual(code_of(d.receive_po, "PO1", "SOAP-1", 9, "2026-04-02", expires="never"), "INVALID_DATE")

    def test_H41_receipt_cannot_be_backdated(self):
        d = depot()
        d.create_po("A", [("SOAP-1", 5)], "2026-04-01")
        d.receive("SOAP-1", 1, "2026-04-05")
        self.assertEqual(code_of(d.receive_po, "PO1", "SOAP-1", 9, "2026-04-04"), "INVALID_DATE")
        self.assertEqual(d.purchase_order("PO1").lines[0].received, 0)

    def test_H42_refused_receipt_changes_nothing(self):
        d = depot()
        po = d.create_po("A", [("SOAP-1", 5)], "2026-04-01")
        self.assertEqual(code_of(d.receive_po, "PO1", "SOAP-1", 6, "2026-04-02"), "OVER_RECEIPT")
        self.assertEqual((po.status, po.lines[0].received, len(d.data.lots), len(d.data.movements)), ("open", 0, 0, 0))


if __name__ == "__main__":
    unittest.main()

# Hidden fail-to-pass tests: the new CLI commands, run as `python3 -m depot` from the tree root.
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
V1 = Path(__file__).resolve().parent.parent / "data" / "store-v1.json"


class CliV2Test(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.store = os.path.join(self.dir.name, "depot.json")

    def tearDown(self):
        self.dir.cleanup()

    def cli(self, *args):
        r = subprocess.run([sys.executable, "-m", "depot", "--store", self.store, *args], cwd=ROOT, capture_output=True, text=True)
        return r.returncode, r.stdout.strip(), r.stderr.strip()

    def ok(self, *args):
        code, out, err = self.cli(*args)
        self.assertEqual(code, 0, f"{args}: {err}")
        return out

    def stock(self):
        self.ok("add-item", "YOGURT", "Yogurt", "cup", "--reorder", "12")
        self.ok("add-item", "TAPE-50", "Packing", "tape", "--unit", "roll", "--reorder", "4")
        self.ok("add-location", "SHOP", "Shop", "floor")
        self.ok("receive", "YOGURT", "5", "--today", "2026-05-01", "--expires", "2026-05-20")
        self.ok("receive", "YOGURT", "5", "--today", "2026-05-01", "--expires", "2026-05-08")
        self.ok("receive", "TAPE-50", "9", "--today", "2026-05-01", "--location", "SHOP")

    def test_H99_add_location_and_locations(self):
        self.assertEqual(self.ok("add-location", "SHOP", "Shop", "floor"), "added location SHOP  Shop floor")
        self.assertEqual(self.ok("add-location", "AISLE-3", "Aisle", "3"), "added location AISLE-3  Aisle 3")
        self.assertEqual(self.ok("locations").splitlines(), ["AISLE-3  Aisle 3", "MAIN  Main", "SHOP  Shop floor"])
        code, _, err = self.cli("add-location", "SHOP", "Again")
        self.assertEqual(code, 2)
        self.assertTrue(err.startswith("error: DUPLICATE: "), err)

    def test_H100_receive_output_unchanged_with_new_flags(self):
        self.ok("add-item", "TAPE-50", "Tape", "--unit", "roll")
        self.ok("add-location", "SHOP", "Shop")
        self.assertEqual(self.ok("receive", "TAPE-50", "9", "--today", "2026-05-01", "--location", "SHOP", "--expires", "2027-01-01"),
                         "received 9 roll of TAPE-50 (on hand 9)")
        self.assertEqual(self.ok("receive", "TAPE-50", "1", "--today", "2026-05-01"), "received 1 roll of TAPE-50 (on hand 10)")
        self.assertEqual(self.ok("issue", "TAPE-50", "2", "--today", "2026-05-02", "--location", "SHOP"), "issued 2 roll of TAPE-50 (on hand 8)")

    def test_H101_stock_at_a_location(self):
        self.stock()
        self.assertEqual(self.ok("stock", "TAPE-50", "--location", "SHOP"), "TAPE-50  9 roll on hand at SHOP")
        self.assertEqual(self.ok("stock", "TAPE-50", "--location", "MAIN"), "TAPE-50  0 roll on hand at MAIN")
        self.assertEqual(self.ok("stock", "YOGURT"), "YOGURT  10 each on hand")

    def test_H102_lots_command(self):
        self.stock()
        self.assertEqual(self.ok("lots", "YOGURT").splitlines(), [
            "L2  MAIN  5 each  expires 2026-05-08",
            "L1  MAIN  5 each  expires 2026-05-20",
        ])
        self.assertEqual(self.ok("lots", "TAPE-50"), "L3  SHOP  9 roll  no expiry")
        self.assertEqual(self.ok("lots", "TAPE-50", "--location", "MAIN"), "no stock")

    def test_H103_transfer_command(self):
        self.stock()
        self.assertEqual(self.ok("transfer", "YOGURT", "7", "MAIN", "SHOP", "--today", "2026-05-02"),
                         "transfer T1: 7 each of YOGURT from MAIN to SHOP (L2 5, L1 2)")
        self.assertEqual(self.ok("stock", "YOGURT", "--location", "SHOP"), "YOGURT  7 each on hand at SHOP")
        code, _, err = self.cli("transfer", "YOGURT", "9", "MAIN", "SHOP", "--today", "2026-05-02")
        self.assertEqual(code, 2)
        self.assertTrue(err.startswith("error: INSUFFICIENT_STOCK: "), err)

    def test_H104_po_create_and_show(self):
        self.stock()
        self.assertEqual(self.ok("po-create", "Northwind", "YOGURT:24", "TAPE-50:6", "--today", "2026-05-02"),
                         "created PO1 for Northwind: 2 lines")
        self.assertEqual(self.ok("po-create", "Northwind", "TAPE-50:1", "--today", "2026-05-02"), "created PO2 for Northwind: 1 line")
        self.assertEqual(self.ok("po", "PO1").splitlines(), [
            "PO1  Northwind  open  created 2026-05-02",
            "  YOGURT  received 0 of 24",
            "  TAPE-50  received 0 of 6",
        ])

    def test_H105_po_receive_command(self):
        self.stock()
        self.ok("po-create", "Northwind", "YOGURT:24", "TAPE-50:6", "--today", "2026-05-02")
        self.assertEqual(self.ok("po-receive", "PO1", "TAPE-50", "6", "--today", "2026-05-03", "--location", "SHOP"),
                         "received 6 roll of TAPE-50 on PO1 into lot L4 at SHOP (PO1 partial)")
        self.assertEqual(self.ok("po-receive", "PO1", "YOGURT", "24", "--today", "2026-05-03", "--expires", "2026-06-01"),
                         "received 24 each of YOGURT on PO1 into lot L5 at MAIN (PO1 received)")
        code, _, err = self.cli("po-receive", "PO1", "YOGURT", "1", "--today", "2026-05-03")
        self.assertEqual(code, 2)
        self.assertTrue(err.startswith("error: PO_STATE: "), err)

    def test_H106_po_close_cancel_and_pos(self):
        self.stock()
        self.ok("po-create", "Northwind", "YOGURT:24", "--today", "2026-05-02")
        self.ok("po-create", "Contoso", "YOGURT:2", "--today", "2026-05-02")
        self.ok("po-receive", "PO1", "YOGURT", "4", "--today", "2026-05-03")
        self.assertEqual(self.ok("po-close", "PO1"), "PO1 closed")
        self.assertEqual(self.ok("po-cancel", "PO2"), "PO2 cancelled")
        self.assertEqual(self.ok("pos").splitlines(), ["PO1  Northwind  closed", "PO2  Contoso  cancelled"])
        self.assertEqual(self.ok("pos", "--status", "closed"), "PO1  Northwind  closed")
        self.assertEqual(self.ok("pos", "--status", "open"), "no purchase orders")

    def test_H107_bad_order_line_argument(self):
        self.stock()
        code, _, err = self.cli("po-create", "Northwind", "YOGURT=4", "--today", "2026-05-02")
        self.assertEqual(code, 2)
        self.assertTrue(err.startswith("error: INVALID_ARGUMENT: "), err)
        code, _, err = self.cli("so-create", "Deli", "YOGURT:many", "--today", "2026-05-02")
        self.assertEqual(code, 2)
        self.assertTrue(err.startswith("error: INVALID_ARGUMENT: "), err)

    def test_H108_so_create_allocate_and_show(self):
        self.stock()
        self.assertEqual(self.ok("so-create", "Deli", "YOGURT:12", "TAPE-50:1", "--today", "2026-05-02"), "created SO1 for Deli: 2 lines")
        self.assertEqual(self.ok("so-allocate", "SO1", "--today", "2026-05-02").splitlines(),
                         ["SO1  YOGURT  allocated 10 of 12", "SO1  TAPE-50  allocated 0 of 1"])
        self.assertEqual(self.ok("so", "SO1").splitlines(), [
            "SO1  Deli  open  from MAIN  created 2026-05-02",
            "  YOGURT  shipped 0 of 12, allocated 10",
            "  TAPE-50  shipped 0 of 1, allocated 0",
        ])
        self.assertEqual(self.ok("lots", "YOGURT").splitlines(), [
            "L2  MAIN  5 each  expires 2026-05-08  (5 allocated)",
            "L1  MAIN  5 each  expires 2026-05-20  (5 allocated)",
        ])

    def test_H109_so_ship_and_cancel(self):
        self.stock()
        self.ok("so-create", "Shop", "TAPE-50:4", "--today", "2026-05-02", "--location", "SHOP")
        self.ok("so-allocate", "SO1", "--today", "2026-05-02")
        self.assertEqual(self.ok("so-ship", "SO1", "--today", "2026-05-03").splitlines(), ["shipped 4 roll of TAPE-50", "SO1 shipped"])
        self.ok("so-create", "Deli", "YOGURT:12", "--today", "2026-05-03")
        self.ok("so-allocate", "SO2", "--today", "2026-05-03")
        self.assertEqual(self.ok("so-ship", "SO2", "--today", "2026-05-03").splitlines(), ["shipped 10 each of YOGURT", "SO2 partial"])
        code, _, err = self.cli("so-ship", "SO2", "--today", "2026-05-03")
        self.assertEqual(code, 2)
        self.assertTrue(err.startswith("error: NOTHING_TO_SHIP: "), err)
        self.assertEqual(self.ok("so-cancel", "SO2"), "SO2 cancelled")
        self.assertEqual(self.ok("sos").splitlines(), ["SO1  Shop  shipped", "SO2  Deli  cancelled"])
        self.assertEqual(self.ok("sos", "--status", "open"), "no sales orders")

    def test_H110_count_command(self):
        self.stock()
        self.assertEqual(self.ok("count", "TAPE-50", "SHOP", "11", "--today", "2026-05-02"),
                         "count C1: TAPE-50 at SHOP expected 9, counted 11, variance +2")
        self.assertEqual(self.ok("count", "YOGURT", "MAIN", "7", "--today", "2026-05-02", "--note", "spot check"),
                         "count C2: YOGURT at MAIN expected 10, counted 7, variance -3")
        self.assertEqual(self.ok("count", "YOGURT", "SHOP", "0", "--today", "2026-05-02"),
                         "count C3: YOGURT at SHOP expected 0, counted 0, variance 0")
        self.assertEqual(self.ok("stock", "TAPE-50"), "TAPE-50  11 roll on hand")

    def test_H111_report_stock_command(self):
        self.stock()
        self.ok("so-create", "Deli", "YOGURT:3", "--today", "2026-05-02")
        self.ok("so-allocate", "SO1", "--today", "2026-05-02")
        self.ok("po-create", "Northwind", "TAPE-50:5", "--today", "2026-05-02")
        self.assertEqual(self.ok("report", "stock", "--today", "2026-05-09").splitlines(), [
            "TAPE-50  on hand 9  allocated 0  available 9  expired 0  on order 5",
            "YOGURT  on hand 10  allocated 0  available 5  expired 5  on order 0",
        ])
        self.assertEqual(self.ok("report", "stock", "--today", "2026-05-02", "--location", "SHOP").splitlines(), [
            "TAPE-50  on hand 9  allocated 0  available 9  expired 0  on order 5",
            "YOGURT  on hand 0  allocated 0  available 0  expired 0  on order 0",
        ])

    def test_H112_report_expiring_command(self):
        self.stock()
        self.assertEqual(self.ok("report", "expiring", "--today", "2026-05-01", "--days", "7"), "L2  YOGURT  MAIN  5 each  expires 2026-05-08")
        self.assertEqual(self.ok("report", "expiring", "--today", "2026-05-01").splitlines(), [
            "L2  YOGURT  MAIN  5 each  expires 2026-05-08",
            "L1  YOGURT  MAIN  5 each  expires 2026-05-20",
        ])
        self.assertEqual(self.ok("report", "expiring", "--today", "2026-05-21"), "nothing expiring")

    def test_H113_report_reorder_command(self):
        self.stock()
        self.assertEqual(self.ok("report", "reorder", "--today", "2026-05-02"), "YOGURT  available 10  on order 0  reorder at 12  order 14")
        self.ok("po-create", "Northwind", "YOGURT:3", "--today", "2026-05-02")
        self.assertEqual(self.ok("report", "reorder", "--today", "2026-05-02"), "nothing to reorder")

    def test_H114_report_usage_errors_and_v1_store_via_cli(self):
        self.stock()
        self.assertEqual(self.cli("report", "valuation", "--today", "2026-05-02")[0], 64)
        self.assertEqual(self.cli("report", "--today", "2026-05-02")[0], 64)
        self.assertEqual(self.cli("report", "stock")[0], 64)
        shutil.copyfile(V1, self.store)
        self.assertEqual(self.ok("lots", "WIDGET-9"), "L3  MAIN  25 each  no expiry")
        self.ok("receive", "ROPE-10", "2", "--today", "2026-02-01")
        with open(self.store, encoding="utf-8") as f:
            self.assertEqual(json.load(f)["version"], 2)


if __name__ == "__main__":
    unittest.main()

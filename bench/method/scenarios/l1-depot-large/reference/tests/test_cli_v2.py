import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class CliV2Test(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.store = os.path.join(self.dir.name, "depot.json")

    def tearDown(self):
        self.dir.cleanup()

    def cli(self, *args):
        argv = [sys.executable, "-m", "depot", "--store", self.store, *args]
        r = subprocess.run(argv, cwd=ROOT, capture_output=True, text=True)
        return r.returncode, r.stdout.strip(), r.stderr.strip()

    def out(self, *args) -> str:
        code, out, err = self.cli(*args)
        self.assertEqual(code, 0, err)
        return out

    def setup_stock(self):
        self.out("add-item", "MILK-1", "Milk", "1l", "--reorder", "10")
        self.out("add-item", "BOLT-M6", "Hex", "bolt", "--unit", "box")
        self.out("add-location", "VAN", "Delivery", "van")
        self.out("receive", "MILK-1", "4", "--today", "2026-03-01", "--expires", "2026-03-20")
        self.out("receive", "MILK-1", "4", "--today", "2026-03-01", "--expires", "2026-03-10")
        self.out("receive", "BOLT-M6", "10", "--today", "2026-03-01", "--location", "VAN")

    def test_locations_lots_and_stock(self):
        self.assertEqual(self.out("add-location", "VAN", "Delivery", "van"), "added location VAN  Delivery van")
        self.assertEqual(self.out("locations"), "MAIN  Main\nVAN  Delivery van")
        self.out("add-item", "MILK-1", "Milk")
        self.assertEqual(self.out("lots", "MILK-1"), "no stock")
        self.assertEqual(self.out("receive", "MILK-1", "4", "--today", "2026-03-01", "--expires", "2026-03-20", "--location", "VAN"),
                         "received 4 each of MILK-1 (on hand 4)")
        self.out("receive", "MILK-1", "2", "--today", "2026-03-01")
        self.assertEqual(self.out("lots", "MILK-1").splitlines(), ["L1  VAN  4 each  expires 2026-03-20", "L2  MAIN  2 each  no expiry"])
        self.assertEqual(self.out("lots", "MILK-1", "--location", "MAIN"), "L2  MAIN  2 each  no expiry")
        self.assertEqual(self.out("stock", "MILK-1", "--location", "VAN"), "MILK-1  4 each on hand at VAN")
        self.assertEqual(self.out("stock", "MILK-1"), "MILK-1  6 each on hand")
        self.assertEqual(self.out("issue", "MILK-1", "1", "--today", "2026-03-02", "--location", "VAN"), "issued 1 each of MILK-1 (on hand 5)")

    def test_transfer(self):
        self.setup_stock()
        self.assertEqual(self.out("transfer", "MILK-1", "6", "MAIN", "VAN", "--today", "2026-03-02"),
                         "transfer T1: 6 each of MILK-1 from MAIN to VAN (L2 4, L1 2)")
        code, _, err = self.cli("transfer", "MILK-1", "1", "VAN", "VAN", "--today", "2026-03-02")
        self.assertEqual(code, 2)
        self.assertTrue(err.startswith("error: SAME_LOCATION: "), err)

    def test_purchase_orders(self):
        self.setup_stock()
        self.assertEqual(self.out("po-create", "Acme", "BOLT-M6:10", "MILK-1:6", "--today", "2026-03-02"), "created PO1 for Acme: 2 lines")
        self.assertEqual(self.out("po-create", "Acme", "BOLT-M6:1", "--today", "2026-03-02"), "created PO2 for Acme: 1 line")
        self.assertEqual(self.out("po-receive", "PO1", "BOLT-M6", "4", "--today", "2026-03-03", "--location", "VAN"),
                         "received 4 box of BOLT-M6 on PO1 into lot L4 at VAN (PO1 partial)")
        self.assertEqual(self.out("po", "PO1").splitlines(), [
            "PO1  Acme  partial  created 2026-03-02",
            "  BOLT-M6  received 4 of 10",
            "  MILK-1  received 0 of 6",
        ])
        self.assertEqual(self.out("po-close", "PO1"), "PO1 closed")
        self.assertEqual(self.out("po-cancel", "PO2"), "PO2 cancelled")
        self.assertEqual(self.out("pos").splitlines(), ["PO1  Acme  closed", "PO2  Acme  cancelled"])
        self.assertEqual(self.out("pos", "--status", "open"), "no purchase orders")
        code, _, err = self.cli("po-create", "Acme", "BOLT-M6", "--today", "2026-03-02")
        self.assertEqual(code, 2)
        self.assertTrue(err.startswith("error: INVALID_ARGUMENT: "), err)

    def test_sales_orders(self):
        self.setup_stock()
        self.assertEqual(self.out("so-create", "Cafe", "MILK-1:10", "--today", "2026-03-02"), "created SO1 for Cafe: 1 line")
        self.assertEqual(self.out("so-allocate", "SO1", "--today", "2026-03-02"), "SO1  MILK-1  allocated 8 of 10")
        self.assertEqual(self.out("so", "SO1").splitlines(), [
            "SO1  Cafe  open  from MAIN  created 2026-03-02",
            "  MILK-1  shipped 0 of 10, allocated 8",
        ])
        self.assertEqual(self.out("lots", "MILK-1").splitlines(), [
            "L2  MAIN  4 each  expires 2026-03-10  (4 allocated)",
            "L1  MAIN  4 each  expires 2026-03-20  (4 allocated)",
        ])
        self.assertEqual(self.out("so-ship", "SO1", "--today", "2026-03-03").splitlines(), ["shipped 8 each of MILK-1", "SO1 partial"])
        self.assertEqual(self.out("so-allocate", "SO1", "--today", "2026-03-03"), "SO1  MILK-1  allocated 0 of 2")
        self.assertEqual(self.out("so-cancel", "SO1"), "SO1 cancelled")
        self.assertEqual(self.out("sos"), "SO1  Cafe  cancelled")
        code, _, err = self.cli("so-ship", "SO1", "--today", "2026-03-03")
        self.assertEqual(code, 2)
        self.assertTrue(err.startswith("error: SO_STATE: "), err)

    def test_counts_and_reports(self):
        self.setup_stock()
        self.assertEqual(self.out("count", "BOLT-M6", "VAN", "7", "--today", "2026-03-02"),
                         "count C1: BOLT-M6 at VAN expected 10, counted 7, variance -3")
        self.assertEqual(self.out("count", "MILK-1", "MAIN", "8", "--today", "2026-03-02"),
                         "count C2: MILK-1 at MAIN expected 8, counted 8, variance 0")
        self.out("po-create", "Dairy", "MILK-1:2", "--today", "2026-03-02")
        self.assertEqual(self.out("report", "stock", "--today", "2026-03-11").splitlines(), [
            "BOLT-M6  on hand 7  allocated 0  available 7  expired 0  on order 0",
            "MILK-1  on hand 8  allocated 0  available 4  expired 4  on order 2",
        ])
        self.assertEqual(self.out("report", "expiring", "--today", "2026-03-01", "--days", "9"),
                         "L2  MILK-1  MAIN  4 each  expires 2026-03-10")
        self.assertEqual(self.out("report", "expiring", "--today", "2026-03-21"), "nothing expiring")
        self.assertEqual(self.out("report", "reorder", "--today", "2026-03-11"), "MILK-1  available 4  on order 2  reorder at 10  order 14")
        self.assertEqual(self.cli("report", "valuation", "--today", "2026-03-11")[0], 64)
        self.assertEqual(self.cli("report", "stock")[0], 64)

    def test_the_store_file_is_version_2(self):
        self.setup_stock()
        with open(self.store, encoding="utf-8") as f:
            raw = json.load(f)
        self.assertEqual(raw["version"], 2)
        self.assertEqual(raw["next_lot"], 4)


if __name__ == "__main__":
    unittest.main()

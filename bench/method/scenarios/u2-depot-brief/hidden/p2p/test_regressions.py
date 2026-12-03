"""Hidden pass-to-pass tests: what worked before days of cover must still work
(the visible tests of the fixture are run as well, from their original copy)."""
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from depot.errors import DepotError
from depot.models import empty_store
from depot.service import Depot
from depot.store import load_store, save_store

ROOT = Path(__file__).resolve().parents[2]


def depot() -> Depot:
    d = Depot(empty_store())
    d.add_item("BOLT-M6", "Hex bolt M6", unit="box", reorder_point=20)
    d.add_item("GLUE-1", "Wood glue")
    return d


class RegressionTest(unittest.TestCase):
    def test_R01_on_hand_as_of_a_day_counts_that_day(self):
        d = depot()
        d.receive("BOLT-M6", 10, "2026-03-01")
        d.issue("BOLT-M6", 4, "2026-03-03")
        self.assertEqual(d.on_hand("BOLT-M6", "2026-03-02"), 10)
        self.assertEqual(d.on_hand("BOLT-M6", "2026-03-03"), 6)

    def test_R02_low_stock_is_unchanged(self):
        d = depot()
        d.receive("BOLT-M6", 20, "2026-03-01")
        self.assertEqual([(i.sku, n) for i, n in d.low_stock()], [("BOLT-M6", 20)])

    def test_R03_issues_and_adjustments_keep_their_rules(self):
        d = depot()
        d.receive("GLUE-1", 4, "2026-03-01")
        with self.assertRaises(DepotError) as cm:
            d.issue("GLUE-1", 5, "2026-03-02")
        self.assertEqual(cm.exception.code, "INSUFFICIENT_STOCK")
        with self.assertRaises(DepotError) as cm:
            d.adjust("GLUE-1", -1, "2026-03-02", " ")
        self.assertEqual(cm.exception.code, "INVALID_ARGUMENT")

    def test_R04_a_store_round_trips(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "depot.json")
            d = depot()
            d.receive("BOLT-M6", 5, "2026-03-01", "first")
            save_store(path, d.data)
            self.assertEqual(load_store(path), d.data)

    def test_R05_the_cli_still_answers_as_before(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = os.path.join(tmp, "depot.json")

            def cli(*a):
                r = subprocess.run([sys.executable, "-m", "depot", "--store", store, *a], cwd=ROOT, capture_output=True, text=True)
                return r.returncode, r.stdout.strip()

            self.assertEqual(cli("add-item", "GLUE-1", "Glue"), (0, "added GLUE-1  Glue  0 each"))
            self.assertEqual(cli("receive", "GLUE-1", "3", "--today", "2026-03-02"), (0, "received 3 each of GLUE-1 (on hand 3)"))
            self.assertEqual(cli("stock", "GLUE-1", "--as-of", "2026-03-02"), (0, "GLUE-1  3 each on hand"))
            self.assertEqual(cli("frobnicate")[0], 64)


if __name__ == "__main__":
    unittest.main()

"""Hidden pass-to-pass tests: what works today must keep working (the visible
tests of the fixture are run as well, from their original copy)."""
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from depot.errors import DepotError
from depot.models import empty_store
from depot.service import Depot

ROOT = Path(__file__).resolve().parents[2]


def depot() -> Depot:
    d = Depot(empty_store())
    d.add_item("BOLT-M6", "Hex bolt M6", unit="box", reorder_point=20)
    d.add_item("GLUE-1", "Wood glue")
    return d


class RegressionTest(unittest.TestCase):
    def test_R01_journal_since_includes_its_first_day(self):
        d = depot()
        d.receive("GLUE-1", 3, "2026-03-02")
        d.receive("BOLT-M6", 10, "2026-03-03")
        self.assertEqual([m.id for m in d.journal(since="2026-03-02")], ["M1", "M2"])
        self.assertEqual([m.id for m in d.journal(since="2026-03-03")], ["M2"])
        self.assertEqual(d.journal(since="2026-03-04"), [])

    def test_R02_journal_orders_by_day_then_id(self):
        d = depot()
        d.receive("GLUE-1", 3, "2026-03-05")
        d.receive("BOLT-M6", 10, "2026-03-01")
        d.receive("BOLT-M6", 2, "2026-03-05")
        self.assertEqual([m.id for m in d.journal()], ["M2", "M1", "M3"])

    def test_R03_since_after_until_is_refused(self):
        with self.assertRaises(DepotError) as cm:
            depot().journal(since="2026-03-02", until="2026-03-01")
        self.assertEqual(cm.exception.code, "INVALID_ARGUMENT")

    def test_R04_on_hand_before_the_first_movement_is_zero(self):
        d = depot()
        d.receive("BOLT-M6", 10, "2026-03-05")
        self.assertEqual(d.on_hand("BOLT-M6", "2026-03-04"), 0)
        self.assertEqual(d.on_hand("BOLT-M6"), 10)

    def test_R05_backdating_is_refused_and_same_day_is_fine(self):
        d = depot()
        d.receive("BOLT-M6", 10, "2026-03-05")
        d.issue("BOLT-M6", 1, "2026-03-05")
        with self.assertRaises(DepotError) as cm:
            d.receive("BOLT-M6", 1, "2026-03-04")
        self.assertEqual(cm.exception.code, "INVALID_DATE")

    def test_R06_an_issue_is_checked_against_all_stock(self):
        d = depot()
        d.receive("BOLT-M6", 5, "2026-03-01")
        d.receive("BOLT-M6", 5, "2026-03-09")
        self.assertEqual(d.issue("BOLT-M6", 10, "2026-03-09").qty, -10)
        self.assertEqual(d.on_hand("BOLT-M6"), 0)

    def test_R07_the_cli_journal_without_bounds_and_usage_errors(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = os.path.join(tmp, "depot.json")

            def cli(*a):
                r = subprocess.run([sys.executable, "-m", "depot", "--store", store, *a], cwd=ROOT, capture_output=True, text=True)
                return r.returncode, r.stdout.strip()

            cli("add-item", "GLUE-1", "Glue")
            cli("receive", "GLUE-1", "3", "--today", "2026-03-02")
            self.assertEqual(cli("journal"), (0, "M1  2026-03-02  GLUE-1  receive  +3"))
            self.assertEqual(cli("journal", "--until", "2026-03-01"), (0, "no movements"))
            self.assertEqual(cli("receive", "GLUE-1", "3")[0], 64)


if __name__ == "__main__":
    unittest.main()

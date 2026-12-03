import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from depot.errors import DepotError
from depot.models import empty_store
from depot.service import Depot

ROOT = Path(__file__).resolve().parents[1]


def depot() -> Depot:
    d = Depot(empty_store())
    d.add_item("BOLT-M6", "Hex bolt M6", unit="box")
    d.add_item("GLUE-1", "Wood glue")
    return d


class CoverTest(unittest.TestCase):
    def test_cover_averages_the_last_30_days(self):
        d = depot()
        d.receive("BOLT-M6", 100, "2026-01-01")
        d.issue("BOLT-M6", 20, "2026-03-01")  # 30 days before: outside
        d.issue("BOLT-M6", 15, "2026-03-21")
        self.assertEqual(d.days_of_cover("BOLT-M6", "2026-03-31"), 130)

    def test_negative_adjustments_count_as_usage_positive_ones_do_not_offset(self):
        d = depot()
        d.receive("BOLT-M6", 100, "2026-03-01")
        d.issue("BOLT-M6", 10, "2026-03-10")
        d.adjust("BOLT-M6", -5, "2026-03-12", "damaged")
        d.adjust("BOLT-M6", 3, "2026-03-15", "found")
        self.assertEqual(d.days_of_cover("BOLT-M6", "2026-03-31"), 176)

    def test_cover_rounds_down(self):
        d = depot()
        d.receive("GLUE-1", 50, "2026-03-01")
        d.issue("GLUE-1", 9, "2026-03-20")
        self.assertEqual(d.days_of_cover("GLUE-1", "2026-03-31"), 136)

    def test_no_usage_and_nothing_on_hand(self):
        d = depot()
        d.receive("GLUE-1", 5, "2026-03-01")
        self.assertIsNone(d.days_of_cover("GLUE-1", "2026-03-31"))
        d.issue("GLUE-1", 5, "2026-03-02")
        self.assertEqual(d.days_of_cover("GLUE-1", "2026-03-31"), 0)
        with self.assertRaises(DepotError) as cm:
            d.days_of_cover("NOPE", "2026-03-31")
        self.assertEqual(cm.exception.code, "NO_SUCH_ITEM")

    def test_short_cover_is_at_most_14_days(self):
        d = depot()
        d.receive("BOLT-M6", 44, "2026-03-01")
        d.issue("BOLT-M6", 30, "2026-03-20")  # 14 days
        d.receive("GLUE-1", 45, "2026-03-01")
        d.issue("GLUE-1", 30, "2026-03-20")  # 15 days
        self.assertEqual([(i.sku, n) for i, n in d.short_cover("2026-03-31")], [("BOLT-M6", 14)])

    def test_the_cli_prints_cover(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = os.path.join(tmp, "depot.json")

            def cli(*a):
                r = subprocess.run([sys.executable, "-m", "depot", "--store", store, *a], cwd=ROOT, capture_output=True, text=True)
                return r.returncode, r.stdout.strip()

            cli("add-item", "GLUE-1", "Glue")
            cli("receive", "GLUE-1", "50", "--today", "2026-03-01")
            self.assertEqual(cli("cover", "GLUE-1", "--as-of", "2026-03-31"), (0, "GLUE-1  no recent usage"))
            cli("issue", "GLUE-1", "9", "--today", "2026-03-20")
            self.assertEqual(cli("cover", "GLUE-1", "--as-of", "2026-03-31"), (0, "GLUE-1  136 days of cover"))
            self.assertEqual(cli("short-cover", "--as-of", "2026-03-31"), (0, "nothing short"))
            self.assertEqual(cli("cover", "GLUE-1")[0], 64)


if __name__ == "__main__":
    unittest.main()

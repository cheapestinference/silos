"""Hidden fail-to-pass tests: a day range includes its last day.

H01–H02 are the reported example (journal --until leaves out its last day);
the others are the other place that reads a range up to a day: the stock on
hand as of a day, in the service and the CLI.
"""
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from depot.models import empty_store
from depot.service import Depot

ROOT = Path(__file__).resolve().parents[2]


def depot() -> Depot:
    d = Depot(empty_store())
    d.add_item("BOLT-M6", "Hex bolt M6", unit="box", reorder_point=20)
    d.add_item("GLUE-1", "Wood glue")
    return d


class Cli(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.store = os.path.join(self.dir.name, "depot.json")

    def tearDown(self):
        self.dir.cleanup()

    def cli(self, *args):
        r = subprocess.run([sys.executable, "-m", "depot", "--store", self.store, *args], cwd=ROOT, capture_output=True, text=True)
        return r.returncode, r.stdout.strip(), r.stderr.strip()

    def march(self):
        self.cli("add-item", "BOLT-M6", "Hex", "bolt", "M6", "--unit", "box")
        self.cli("receive", "BOLT-M6", "50", "--today", "2026-03-01", "--note", "first delivery")
        self.cli("issue", "BOLT-M6", "5", "--today", "2026-03-12")
        self.cli("issue", "BOLT-M6", "8", "--today", "2026-03-31")
        self.cli("receive", "BOLT-M6", "20", "--today", "2026-04-01")


class UntilDayTest(Cli):
    def test_H01_the_reported_example_journal_until_includes_its_last_day(self):
        self.march()
        code, out, err = self.cli("journal", "--since", "2026-03-01", "--until", "2026-03-31")
        self.assertEqual(code, 0, err)
        self.assertEqual(out.splitlines(), [
            "M1  2026-03-01  BOLT-M6  receive  +50  first delivery",
            "M2  2026-03-12  BOLT-M6  issue  -5",
            "M3  2026-03-31  BOLT-M6  issue  -8",
        ])

    def test_H02_depot_journal_includes_the_until_day(self):
        d = depot()
        d.receive("GLUE-1", 3, "2026-03-02")
        d.receive("BOLT-M6", 10, "2026-03-03")
        d.issue("GLUE-1", 1, "2026-03-04")
        self.assertEqual([m.id for m in d.journal(until="2026-03-03")], ["M1", "M2"])
        self.assertEqual([m.id for m in d.journal(since="2026-03-03", until="2026-03-03")], ["M2"])
        self.assertEqual([m.id for m in d.journal(since="2026-03-02", until="2026-03-04")], ["M1", "M2", "M3"])

    def test_H03_on_hand_as_of_a_day_counts_that_days_movements(self):
        d = depot()
        d.receive("BOLT-M6", 10, "2026-03-01")
        d.issue("BOLT-M6", 4, "2026-03-03")
        self.assertEqual(d.on_hand("BOLT-M6", "2026-03-01"), 10)
        self.assertEqual(d.on_hand("BOLT-M6", "2026-03-03"), 6)

    def test_H04_on_hand_as_of_the_last_movement_day_equals_on_hand_now(self):
        d = depot()
        d.receive("GLUE-1", 7, "2026-03-01")
        d.adjust("GLUE-1", -2, "2026-03-09", "leaked")
        self.assertEqual(d.on_hand("GLUE-1", "2026-03-09"), d.on_hand("GLUE-1"))
        self.assertEqual(d.on_hand("GLUE-1", "2026-03-09"), 5)

    def test_H05_on_hand_as_of_a_day_with_several_movements_counts_them_all(self):
        d = depot()
        d.receive("BOLT-M6", 30, "2026-03-05")
        d.issue("BOLT-M6", 12, "2026-03-05")
        d.receive("BOLT-M6", 4, "2026-03-05")
        self.assertEqual(d.on_hand("BOLT-M6", "2026-03-04"), 0)
        self.assertEqual(d.on_hand("BOLT-M6", "2026-03-05"), 22)

    def test_H06_the_cli_stock_as_of_a_movement_day_counts_it(self):
        self.march()
        self.assertEqual(self.cli("stock", "BOLT-M6", "--as-of", "2026-03-01")[1], "BOLT-M6  50 box on hand")
        self.assertEqual(self.cli("stock", "BOLT-M6", "--as-of", "2026-03-31")[1], "BOLT-M6  37 box on hand")
        self.assertEqual(self.cli("stock", "BOLT-M6", "--as-of", "2026-04-01")[1], "BOLT-M6  57 box on hand")

    def test_H07_the_cli_stock_as_of_the_first_receipt_day_is_not_zero(self):
        self.cli("add-item", "GLUE-1", "Glue")
        self.cli("receive", "GLUE-1", "3", "--today", "2026-05-10")
        code, out, err = self.cli("stock", "GLUE-1", "--as-of", "2026-05-10")
        self.assertEqual((code, out), (0, "GLUE-1  3 each on hand"), err)


if __name__ == "__main__":
    unittest.main()

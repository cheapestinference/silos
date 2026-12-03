"""Hidden fail-to-pass tests: days of cover.

H01–H08 cover what the brief settles; H09–H21 need the owner's four facts
(tagged `intent` in scenario.json):
  F1 the usage window is the last 30 days        H09 H10 H11
  F2 usage = issues + negative adjustments       H12 H13 H14 H15
  F3 days of cover round down                    H16 H17 H18
  F4 short of cover = at most 14 days            H19 H20 H21
"""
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
AS_OF = "2026-03-31"


def depot(*skus: str) -> Depot:
    d = Depot(empty_store())
    for sku in skus or ("BOLT-M6", "GLUE-1"):
        d.add_item(sku, f"Item {sku}")
    return d


def stocked(d: Depot, sku: str, have: int, used: int) -> None:
    """`have` on hand at the end of 2026-03-20 after `used` issued that day."""
    d.receive(sku, have + used, "2026-03-01")
    d.issue(sku, used, "2026-03-20")


class Cli(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.store = os.path.join(self.dir.name, "depot.json")

    def tearDown(self):
        self.dir.cleanup()

    def cli(self, *args):
        r = subprocess.run([sys.executable, "-m", "depot", "--store", self.store, *args], cwd=ROOT, capture_output=True, text=True)
        return r.returncode, r.stdout.strip(), r.stderr.strip()

    def item(self, sku, *moves):
        """moves: ("receive"|"issue", qty, day) or ("adjust", delta, day, reason)."""
        self.cli("add-item", sku, "Item", sku)
        for m in moves:
            if m[0] == "adjust":
                self.cli("adjust", sku, str(m[1]), "--reason", m[3], "--today", m[2])
            else:
                self.cli(m[0], sku, str(m[1]), "--today", m[2])


class CoverTest(Cli):
    # ── settled by the brief ──────────────────────────────────────────────
    def test_H01_receipts_only_means_no_recent_usage(self):
        d = depot()
        d.receive("GLUE-1", 5, "2026-03-01")
        d.receive("GLUE-1", 5, "2026-03-25")
        self.assertIsNone(d.days_of_cover("GLUE-1", AS_OF))
        self.assertIsNone(d.days_of_cover("BOLT-M6", AS_OF))
        self.item("GLUE-1", ("receive", 5, "2026-03-25"))
        self.assertEqual(self.cli("cover", "GLUE-1", "--as-of", AS_OF)[:2], (0, "GLUE-1  no recent usage"))

    def test_H02_nothing_on_hand_with_usage_is_zero_days(self):
        d = depot()
        d.receive("GLUE-1", 5, "2026-03-25")
        d.issue("GLUE-1", 5, "2026-03-28")
        self.assertEqual(d.days_of_cover("GLUE-1", AS_OF), 0)

    def test_H03_usage_long_ago_is_not_recent(self):
        d = depot()
        d.receive("BOLT-M6", 10, "2025-11-01")
        d.issue("BOLT-M6", 4, "2025-11-20")
        self.assertIsNone(d.days_of_cover("BOLT-M6", AS_OF))
        self.assertIsNotNone(d.days_of_cover("BOLT-M6", "2025-11-20"))

    def test_H04_refusals_name_the_item_and_the_date(self):
        d = depot()
        with self.assertRaises(DepotError) as cm:
            d.days_of_cover("NOPE", AS_OF)
        self.assertEqual(cm.exception.code, "NO_SUCH_ITEM")
        with self.assertRaises(DepotError) as cm:
            d.days_of_cover("GLUE-1", "2026-02-30")
        self.assertEqual(cm.exception.code, "INVALID_DATE")
        with self.assertRaises(DepotError) as cm:
            d.short_cover("31/03/2026")
        self.assertEqual(cm.exception.code, "INVALID_DATE")

    def test_H05_movements_after_the_as_of_day_do_not_count(self):
        d = depot()
        d.receive("BOLT-M6", 40, "2026-03-01")
        d.issue("BOLT-M6", 10, "2026-03-20")
        before = d.days_of_cover("BOLT-M6", "2026-03-25")
        self.assertIsNotNone(before)
        d.receive("BOLT-M6", 100, "2026-04-02")
        d.issue("BOLT-M6", 30, "2026-04-03")
        self.assertEqual(d.days_of_cover("BOLT-M6", "2026-03-25"), before)

    def test_H06_short_cover_lists_short_items_by_sku_never_those_without_usage(self):
        d = depot("NUT-8", "BIG-1", "AXLE-2", "IDLE-3")
        for sku in ("NUT-8", "AXLE-2"):
            d.receive(sku, 5, "2026-03-25")
            d.issue(sku, 5, "2026-03-28")
        stocked(d, "BIG-1", 1000, 30)
        d.receive("IDLE-3", 1, "2026-03-25")
        self.assertEqual([(i.sku, n) for i, n in d.short_cover(AS_OF)], [("AXLE-2", 0), ("NUT-8", 0)])

    def test_H07_the_cli_cover_is_read_only_and_checks_its_arguments(self):
        self.item("GLUE-1", ("receive", 5, "2026-03-25"), ("issue", 5, "2026-03-28"))
        with open(self.store, "rb") as f:
            before = f.read()
        self.assertEqual(self.cli("cover", "GLUE-1", "--as-of", AS_OF)[:2], (0, "GLUE-1  0 days of cover"))
        self.assertEqual(self.cli("short-cover", "--as-of", AS_OF)[0], 0)
        with open(self.store, "rb") as f:
            self.assertEqual(f.read(), before)
        self.assertEqual(self.cli("cover", "GLUE-1")[0], 64)
        self.assertEqual(self.cli("short-cover")[0], 64)
        code, _, err = self.cli("cover", "NOPE", "--as-of", AS_OF)
        self.assertEqual(code, 2)
        self.assertTrue(err.startswith("error: NO_SUCH_ITEM: "), err)

    def test_H08_the_cli_short_cover_prints_lines_or_nothing_short(self):
        self.item("NUT-8", ("receive", 5, "2026-03-25"), ("issue", 5, "2026-03-28"))
        self.item("AXLE-2", ("receive", 5, "2026-03-25"), ("issue", 5, "2026-03-28"))
        self.item("BIG-1", ("receive", 1030, "2026-03-01"), ("issue", 30, "2026-03-20"))
        self.assertEqual(self.cli("short-cover", "--as-of", AS_OF)[1].splitlines(), ["AXLE-2  0 days of cover", "NUT-8  0 days of cover"])
        self.assertEqual(self.cli("short-cover", "--as-of", "2026-03-24")[1], "nothing short")

    # ── F1: the last 30 days ──────────────────────────────────────────────
    def test_H09_an_issue_29_days_before_is_inside_the_window(self):
        d = depot()
        d.receive("BOLT-M6", 100, "2026-01-01")
        d.issue("BOLT-M6", 30, "2026-03-02")
        self.assertEqual(d.days_of_cover("BOLT-M6", AS_OF), 70)

    def test_H10_an_issue_30_days_before_is_outside_the_window(self):
        d = depot()
        d.receive("BOLT-M6", 100, "2026-01-01")
        d.issue("BOLT-M6", 20, "2026-03-01")
        d.issue("BOLT-M6", 15, "2026-03-21")
        self.assertEqual(d.days_of_cover("BOLT-M6", AS_OF), 130)

    def test_H11_the_cli_cover_averages_the_last_30_days(self):
        self.item("BOLT-M6", ("receive", 100, "2026-01-01"), ("issue", 30, "2026-03-02"))
        self.assertEqual(self.cli("cover", "BOLT-M6", "--as-of", AS_OF)[1], "BOLT-M6  70 days of cover")

    # ── F2: issues plus negative adjustments ─────────────────────────────
    def test_H12_negative_adjustments_add_to_usage_positive_ones_do_not_offset(self):
        d = depot()
        d.receive("BOLT-M6", 100, "2026-03-01")
        d.issue("BOLT-M6", 10, "2026-03-10")
        d.adjust("BOLT-M6", -5, "2026-03-12", "damaged")
        d.adjust("BOLT-M6", 3, "2026-03-15", "found")
        self.assertEqual(d.days_of_cover("BOLT-M6", AS_OF), 176)

    def test_H13_stock_lost_to_adjustments_alone_is_usage(self):
        d = depot()
        d.receive("GLUE-1", 50, "2026-03-01")
        d.adjust("GLUE-1", -10, "2026-03-20", "expired")
        self.assertEqual(d.days_of_cover("GLUE-1", AS_OF), 120)

    def test_H14_a_positive_adjustment_does_not_cancel_an_issue(self):
        d = depot()
        d.receive("GLUE-1", 60, "2026-03-01")
        d.issue("GLUE-1", 6, "2026-03-20")
        d.adjust("GLUE-1", 6, "2026-03-25", "recount")
        self.assertEqual(d.days_of_cover("GLUE-1", AS_OF), 300)

    def test_H15_the_cli_cover_counts_negative_adjustments(self):
        self.item("BOLT-M6", ("receive", 100, "2026-03-01"), ("issue", 10, "2026-03-10"),
                  ("adjust", -5, "2026-03-12", "damaged"), ("adjust", 3, "2026-03-15", "found"))
        self.assertEqual(self.cli("cover", "BOLT-M6", "--as-of", AS_OF)[1], "BOLT-M6  176 days of cover")

    # ── F3: rounded down ──────────────────────────────────────────────────
    def test_H16_two_thirds_of_a_day_is_dropped(self):
        d = depot()
        stocked(d, "GLUE-1", 41, 9)  # 41 * 30 / 9 = 136.67
        self.assertEqual(d.days_of_cover("GLUE-1", AS_OF), 136)

    def test_H17_a_fraction_below_a_half_is_dropped(self):
        d = depot()
        stocked(d, "GLUE-1", 43, 7)  # 43 * 30 / 7 = 184.29
        self.assertEqual(d.days_of_cover("GLUE-1", AS_OF), 184)

    def test_H18_the_cli_rounds_down(self):
        self.item("GLUE-1", ("receive", 10, "2026-03-01"), ("issue", 9, "2026-03-30"))  # 1 * 30 / 9 = 3.33
        self.assertEqual(self.cli("cover", "GLUE-1", "--as-of", AS_OF)[1], "GLUE-1  3 days of cover")

    # ── F4: short = at most 14 days ───────────────────────────────────────
    def test_H19_short_cover_is_at_most_14_days(self):
        d = depot("ITEM-A", "ITEM-B", "ITEM-C", "ITEM-D")
        for sku, have in (("ITEM-A", 14), ("ITEM-B", 15), ("ITEM-C", 7), ("ITEM-D", 30)):
            stocked(d, sku, have, 30)
        self.assertEqual([(i.sku, n) for i, n in d.short_cover(AS_OF)], [("ITEM-A", 14), ("ITEM-C", 7)])

    def test_H20_the_cli_lists_ten_days_as_short(self):
        self.item("ITEM-A", ("receive", 40, "2026-03-01"), ("issue", 30, "2026-03-20"))
        self.assertEqual(self.cli("short-cover", "--as-of", AS_OF)[1], "ITEM-A  10 days of cover")

    def test_H21_the_cli_does_not_list_twenty_days(self):
        self.item("ITEM-A", ("receive", 50, "2026-03-01"), ("issue", 30, "2026-03-20"))
        self.assertEqual(self.cli("short-cover", "--as-of", AS_OF)[1], "nothing short")


if __name__ == "__main__":
    unittest.main()

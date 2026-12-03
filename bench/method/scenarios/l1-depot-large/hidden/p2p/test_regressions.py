# Hidden pass-to-pass tests: what worked in version 1 keeps working.
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from depot.errors import DepotError
from depot.models import empty_store
from depot.service import Depot
from depot.store import load_store, parse_store, save_store

ROOT = Path(__file__).resolve().parents[2]
V1 = Path(__file__).resolve().parent.parent / "data" / "store-v1.json"


def code_of(fn, *args, **kwargs):
    try:
        fn(*args, **kwargs)
    except DepotError as e:
        return e.code
    return None


def depot():
    d = Depot(empty_store())
    d.add_item("CLAMP-4", "Clamp 4in", reorder_point=5)
    d.add_item("ROPE-10", "Rope 10m", unit="coil")
    return d


class RegressionsTest(unittest.TestCase):
    def test_H115_receive_issue_on_hand(self):
        d = depot()
        d.receive("CLAMP-4", 12, "2026-06-01")
        m = d.issue("CLAMP-4", 5, "2026-06-02", "job 7")
        self.assertEqual((m.id, m.kind, m.qty, m.note), ("M2", "issue", -5, "job 7"))
        self.assertEqual(d.on_hand("CLAMP-4"), 7)
        self.assertEqual(d.on_hand("CLAMP-4", "2026-06-01"), 12)

    def test_H116_issue_more_than_on_hand_refused(self):
        d = depot()
        d.receive("CLAMP-4", 2, "2026-06-01")
        self.assertEqual(code_of(d.issue, "CLAMP-4", 3, "2026-06-01"), "INSUFFICIENT_STOCK")
        self.assertEqual(d.on_hand("CLAMP-4"), 2)

    def test_H117_adjust_both_ways(self):
        d = depot()
        d.receive("ROPE-10", 3, "2026-06-01")
        self.assertEqual(d.adjust("ROPE-10", 2, "2026-06-02", "found").qty, 2)
        self.assertEqual(d.adjust("ROPE-10", -4, "2026-06-03", "cut").qty, -4)
        self.assertEqual(d.on_hand("ROPE-10"), 1)
        self.assertEqual(code_of(d.adjust, "ROPE-10", -2, "2026-06-03", "cut"), "INSUFFICIENT_STOCK")
        self.assertEqual(code_of(d.adjust, "ROPE-10", 0, "2026-06-03", "none"), "INVALID_ARGUMENT")

    def test_H118_backdating_refused(self):
        d = depot()
        d.receive("CLAMP-4", 2, "2026-06-05")
        self.assertEqual(code_of(d.receive, "CLAMP-4", 1, "2026-06-04"), "INVALID_DATE")
        self.assertEqual(code_of(d.receive, "CLAMP-4", 1, "2026-06-31"), "INVALID_DATE")

    def test_H119_history_journal_and_low_stock(self):
        d = depot()
        d.receive("ROPE-10", 3, "2026-06-02")
        d.receive("CLAMP-4", 6, "2026-06-01")
        d.issue("CLAMP-4", 1, "2026-06-03")
        self.assertEqual([m.id for m in d.history("CLAMP-4")], ["M2", "M3"])
        self.assertEqual([m.id for m in d.journal()], ["M2", "M1", "M3"])
        self.assertEqual([(i.sku, n) for i, n in d.low_stock()], [("CLAMP-4", 5)])

    def test_H120_items_and_refusals(self):
        d = depot()
        self.assertEqual([i.sku for i in d.items()], ["CLAMP-4", "ROPE-10"])
        self.assertEqual(code_of(d.add_item, "CLAMP-4", "Again"), "DUPLICATE")
        self.assertEqual(code_of(d.receive, "NOPE", 1, "2026-06-01"), "NO_SUCH_ITEM")
        self.assertEqual([i.sku for i in d.search("rope")], ["ROPE-10"])

    def test_H121_store_round_trip(self):
        d = depot()
        d.receive("CLAMP-4", 4, "2026-06-01")
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "depot.json")
            save_store(path, d.data)
            self.assertEqual(load_store(path), d.data)
            self.assertEqual(load_store(os.path.join(tmp, "none.json")), empty_store())

    def test_H122_cli_v1_commands_keep_their_output(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = os.path.join(tmp, "depot.json")

            def run(*args):
                r = subprocess.run([sys.executable, "-m", "depot", "--store", store, *args], cwd=ROOT, capture_output=True, text=True)
                return r.returncode, r.stdout.strip()

            self.assertEqual(run("add-item", "CLAMP-4", "Clamp", "--reorder", "5"), (0, "added CLAMP-4  Clamp  0 each  (reorder at 5)"))
            self.assertEqual(run("receive", "CLAMP-4", "8", "--today", "2026-06-01"), (0, "received 8 each of CLAMP-4 (on hand 8)"))
            self.assertEqual(run("issue", "CLAMP-4", "3", "--today", "2026-06-02"), (0, "issued 3 each of CLAMP-4 (on hand 5)"))
            self.assertEqual(run("adjust", "CLAMP-4", "-1", "--reason", "bent", "--today", "2026-06-03"), (0, "adjusted CLAMP-4 by -1 (on hand 4)"))
            self.assertEqual(run("stock", "CLAMP-4", "--as-of", "2026-06-01"), (0, "CLAMP-4  8 each on hand"))
            self.assertEqual(run("history", "CLAMP-4")[1].splitlines()[-1], "M3  2026-06-03  adjust  -1  bent")
            self.assertEqual(run("low-stock"), (0, "CLAMP-4  4 each on hand, reorder at 5"))

    def test_H123_cli_exit_codes(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = os.path.join(tmp, "depot.json")

            def code(*args):
                return subprocess.run([sys.executable, "-m", "depot", "--store", store, *args], cwd=ROOT, capture_output=True, text=True).returncode

            self.assertEqual(code("frobnicate"), 64)
            self.assertEqual(code("add-item", "CLAMP-4", "Clamp"), 0)
            self.assertEqual(code("receive", "CLAMP-4", "1"), 64)
            self.assertEqual(code("issue", "CLAMP-4", "1", "--today", "2026-06-01"), 2)

    def test_H124_quantities_must_be_whole_and_positive(self):
        d = depot()
        for qty in (0, -1, 1.5, True):
            self.assertEqual(code_of(d.receive, "CLAMP-4", qty, "2026-06-01"), "INVALID_ARGUMENT", qty)


    def test_H98_broken_version_1_still_refused(self):
        raw = json.loads(V1.read_text(encoding="utf-8"))
        raw["movements"][3]["qty"] = -50
        self.assertEqual(code_of(parse_store, json.dumps(raw)), "INVALID_STORE")
        raw = json.loads(V1.read_text(encoding="utf-8"))
        raw["movements"][0]["sku"] = "NOPE"
        self.assertEqual(code_of(parse_store, json.dumps(raw)), "INVALID_STORE")


if __name__ == "__main__":
    unittest.main()

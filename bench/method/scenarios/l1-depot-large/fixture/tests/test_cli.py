import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class CliTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.store = os.path.join(self.dir.name, "depot.json")

    def tearDown(self):
        self.dir.cleanup()

    def run_cli(self, *args, store=True):
        argv = [sys.executable, "-m", "depot"] + (["--store", self.store] if store else []) + list(args)
        r = subprocess.run(argv, cwd=ROOT, capture_output=True, text=True)
        return r.returncode, r.stdout.strip(), r.stderr.strip()

    def test_add_receive_issue_and_stock(self):
        self.assertEqual(self.run_cli("add-item", "BOLT-M6", "Hex", "bolt", "M6", "--unit", "box", "--reorder", "20"),
                         (0, "added BOLT-M6  Hex bolt M6  0 box  (reorder at 20)", ""))
        self.assertEqual(self.run_cli("receive", "BOLT-M6", "50", "--today", "2026-03-01", "--note", "first delivery")[:2],
                         (0, "received 50 box of BOLT-M6 (on hand 50)"))
        self.assertEqual(self.run_cli("issue", "BOLT-M6", "35", "--today", "2026-03-04")[:2],
                         (0, "issued 35 box of BOLT-M6 (on hand 15)"))
        self.assertEqual(self.run_cli("adjust", "BOLT-M6", "-2", "--reason", "damaged", "--today", "2026-03-05")[:2],
                         (0, "adjusted BOLT-M6 by -2 (on hand 13)"))
        self.assertEqual(self.run_cli("stock", "BOLT-M6", "--as-of", "2026-03-04")[1], "BOLT-M6  15 box on hand")
        self.assertEqual(self.run_cli("items")[1], "BOLT-M6  Hex bolt M6  13 box  (reorder at 20)")
        self.assertEqual(self.run_cli("low-stock")[1], "BOLT-M6  13 box on hand, reorder at 20")
        self.assertEqual(self.run_cli("history", "BOLT-M6")[1].splitlines(), [
            "M1  2026-03-01  receive  +50  first delivery",
            "M2  2026-03-04  issue  -35",
            "M3  2026-03-05  adjust  -2  damaged",
        ])

    def test_refusals_exit_2_with_the_code(self):
        self.run_cli("add-item", "GLUE-1", "Glue")
        code, out, err = self.run_cli("issue", "GLUE-1", "1", "--today", "2026-03-01")
        self.assertEqual((code, out), (2, ""))
        self.assertTrue(err.startswith("error: INSUFFICIENT_STOCK: "), err)
        code, _, err = self.run_cli("receive", "GLUE-1", "two", "--today", "2026-03-01")
        self.assertEqual(code, 2)
        self.assertTrue(err.startswith("error: INVALID_ARGUMENT: "), err)

    def test_empty_lists_print_a_placeholder(self):
        self.assertEqual(self.run_cli("items")[1], "no items")
        self.assertEqual(self.run_cli("low-stock")[1], "nothing low")
        self.run_cli("add-item", "GLUE-1", "Glue")
        self.assertEqual(self.run_cli("history", "GLUE-1")[1], "no movements")

    def test_usage_errors_exit_64(self):
        self.assertEqual(self.run_cli("frobnicate")[0], 64)
        self.assertEqual(self.run_cli("items", store=False)[0], 64)
        self.run_cli("add-item", "GLUE-1", "Glue")
        self.assertEqual(self.run_cli("receive", "GLUE-1", "3")[0], 64)  # no --today
        self.assertFalse(os.path.exists(self.store + ".tmp"))


if __name__ == "__main__":
    unittest.main()

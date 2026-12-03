import json
import os
import tempfile
import unittest

from depot.errors import DepotError
from depot.models import empty_store
from depot.service import Depot
from depot.store import load_store, parse_store, save_store


class StoreTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.path = os.path.join(self.dir.name, "depot.json")

    def tearDown(self):
        self.dir.cleanup()

    def test_a_missing_file_loads_as_an_empty_store(self):
        self.assertEqual(load_store(self.path), empty_store())

    def test_a_saved_store_loads_back_equal(self):
        d = Depot(empty_store())
        d.add_item("BOLT-M6", "Hex bolt M6", unit="box", reorder_point=20)
        d.receive("BOLT-M6", 50, "2026-03-01", "first delivery")
        d.issue("BOLT-M6", 5, "2026-03-02")
        save_store(self.path, d.data)
        self.assertEqual(load_store(self.path), d.data)
        with open(self.path, encoding="utf-8") as f:
            self.assertTrue(f.read().endswith("\n"))
        self.assertEqual(os.listdir(self.dir.name), ["depot.json"])

    def test_broken_stores_are_refused(self):
        good = {
            "version": 1,
            "items": [{"sku": "BOLT-M6", "name": "Bolt", "unit": "box", "reorder_point": 0}],
            "movements": [{"id": "M1", "sku": "BOLT-M6", "kind": "receive", "qty": 5, "on": "2026-03-01", "note": ""}],
            "next_movement": 2,
        }
        parse_store(json.dumps(good))
        variants = [
            "{",
            "[]",
            json.dumps({**good, "version": 7}),
            json.dumps({**good, "next_movement": 0}),
            json.dumps({**good, "movements": [{**good["movements"][0], "sku": "NUT-1"}]}),
            json.dumps({**good, "movements": [{**good["movements"][0], "qty": -5}]}),
            json.dumps({**good, "movements": [{**good["movements"][0], "kind": "steal"}]}),
            json.dumps({**good, "items": good["items"] * 2}),
        ]
        for text in variants:
            with self.assertRaises(DepotError) as cm:
                parse_store(text)
            self.assertEqual(cm.exception.code, "INVALID_STORE", text)


if __name__ == "__main__":
    unittest.main()

# Hidden fail-to-pass tests: store version 2, validation, the version-1 migration.
import json
import os
import shutil
import tempfile
import unittest
from pathlib import Path

from depot.errors import DepotError
from depot.models import empty_store
from depot.service import Depot
from depot.store import load_store, parse_store, save_store, serialize_store

V1 = Path(__file__).resolve().parent.parent / "data" / "store-v1.json"

KEYS = [
    "version", "items", "locations", "lots", "movements", "purchase_orders", "sales_orders",
    "allocations", "counts", "next_movement", "next_lot", "next_transfer", "next_po", "next_so", "next_count",
]


def code_of(fn, *args, **kwargs):
    try:
        fn(*args, **kwargs)
    except DepotError as e:
        return e.code
    return None


def busy():
    d = Depot(empty_store())
    d.add_item("YOGURT", "Yogurt cup", reorder_point=3)
    d.add_item("TAPE-50", "Packing tape", unit="roll")
    d.add_location("SHOP", "Shop floor")
    d.receive("YOGURT", 8, "2026-05-01", expires="2026-05-20")
    d.transfer("YOGURT", 3, "MAIN", "SHOP", "2026-05-02")
    d.create_po("Dairy", [("YOGURT", 10), ("TAPE-50", 2)], "2026-05-02")
    d.receive_po("PO1", "TAPE-50", 2, "2026-05-03")
    d.create_so("Deli", [("YOGURT", 4)], "2026-05-03")
    d.allocate("SO1", "2026-05-03")
    d.count("YOGURT", "SHOP", 2, "2026-05-04")
    return d


class StoreV2Test(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.path = os.path.join(self.dir.name, "depot.json")

    def tearDown(self):
        self.dir.cleanup()

    def test_H87_empty_store_is_version_2(self):
        s = empty_store()
        self.assertEqual(s.version, 2)
        self.assertEqual([(l.code, l.name) for l in s.locations], [("MAIN", "Main")])
        self.assertEqual((s.next_lot, s.next_transfer, s.next_po, s.next_so, s.next_count), (1, 1, 1, 1, 1))
        self.assertEqual((s.lots, s.purchase_orders, s.sales_orders, s.allocations, s.counts), ([], [], [], [], []))

    def test_H88_file_has_the_version_2_keys(self):
        save_store(self.path, busy().data)
        with open(self.path, encoding="utf-8") as f:
            raw = json.load(f)
        self.assertEqual(raw["version"], 2)
        self.assertEqual(sorted(raw), sorted(KEYS))
        self.assertEqual(raw["movements"][0]["lots"], [{"lot": "L1", "qty": 8}])

    def test_H89_busy_store_round_trips(self):
        d = busy()
        save_store(self.path, d.data)
        self.assertEqual(load_store(self.path), d.data)

    def test_H90_counters_survive_a_reload(self):
        save_store(self.path, busy().data)
        d = Depot(load_store(self.path))
        self.assertEqual(d.transfer("YOGURT", 1, "MAIN", "SHOP", "2026-05-05").id, "T2")
        self.assertEqual(d.create_po("Dairy", [("YOGURT", 1)], "2026-05-05").id, "PO2")
        self.assertEqual(d.create_so("Deli", [("YOGURT", 1)], "2026-05-05").id, "SO2")
        self.assertEqual(d.count("YOGURT", "MAIN", 5, "2026-05-05").id, "C2")
        self.assertEqual(d.receive("TAPE-50", 1, "2026-05-05").lots[0].lot, "L4")

    def test_H91_version_1_file_loads_with_main_and_lots_in_sku_order(self):
        data = parse_store(V1.read_text(encoding="utf-8"))
        self.assertEqual(data.version, 2)
        self.assertEqual([(l.code, l.name) for l in data.locations], [("MAIN", "Main")])
        self.assertEqual([(l.id, l.sku, l.received, l.expires) for l in data.lots], [
            ("L1", "ANCHOR-2", "2026-01-12", None),
            ("L2", "CLAMP-4", "2026-01-11", None),
            ("L3", "WIDGET-9", "2026-01-10", None),
        ])
        self.assertEqual((data.next_lot, data.next_movement), (4, 7))

    def test_H92_version_1_movements_move_to_main_in_their_lot(self):
        data = parse_store(V1.read_text(encoding="utf-8"))
        got = [(m.id, m.location, [(p.lot, p.qty) for p in m.lots], m.ref) for m in data.movements]
        self.assertEqual(got, [
            ("M1", "MAIN", [("L3", 30)], ""),
            ("M2", "MAIN", [("L2", 8)], ""),
            ("M3", "MAIN", [("L1", 12)], ""),
            ("M4", "MAIN", [("L3", -5)], ""),
            ("M5", "MAIN", [("L1", -2)], ""),
            ("M6", "MAIN", [("L2", -8)], ""),
        ])
        d = Depot(data)
        self.assertEqual((d.on_hand("WIDGET-9"), d.on_hand("ANCHOR-2"), d.on_hand("CLAMP-4")), (25, 10, 0))
        self.assertEqual(d.lots("ROPE-10"), [])

    def test_H93_version_1_file_is_saved_as_version_2(self):
        shutil.copyfile(V1, self.path)
        d = Depot(load_store(self.path))
        d.issue("WIDGET-9", 5, "2026-02-01")
        save_store(self.path, d.data)
        with open(self.path, encoding="utf-8") as f:
            raw = json.load(f)
        self.assertEqual(raw["version"], 2)
        self.assertEqual(sorted(raw), sorted(KEYS))
        again = Depot(load_store(self.path))
        self.assertEqual(again.on_hand("WIDGET-9"), 20)
        self.assertEqual(again.receive("ROPE-10", 1, "2026-02-01").lots[0].lot, "L4")

    def test_H94_unknown_versions_refused(self):
        raw = json.loads(serialize_store(busy().data))
        for v in (0, 3, "2", None, True):
            self.assertEqual(code_of(parse_store, json.dumps(dict(raw, version=v))), "INVALID_STORE", v)

    def test_H95_broken_references_refused(self):
        raw = json.loads(serialize_store(busy().data))

        def broken(fn):
            copy = json.loads(json.dumps(raw))
            fn(copy)
            return code_of(parse_store, json.dumps(copy))

        self.assertEqual(broken(lambda r: r["movements"][1].update(location="ATTIC")), "INVALID_STORE")
        self.assertEqual(broken(lambda r: r["movements"][0]["lots"][0].update(lot="L77")), "INVALID_STORE")
        self.assertEqual(broken(lambda r: r["lots"][0].update(sku="NOPE")), "INVALID_STORE")
        self.assertEqual(broken(lambda r: r["allocations"][0].update(lot="L77")), "INVALID_STORE")
        self.assertEqual(broken(lambda r: r["sales_orders"][0].update(location="ATTIC")), "INVALID_STORE")
        self.assertEqual(broken(lambda r: r["purchase_orders"][0]["lines"][0].update(sku="NOPE")), "INVALID_STORE")

    def test_H96_broken_records_refused(self):
        raw = json.loads(serialize_store(busy().data))

        def broken(fn):
            copy = json.loads(json.dumps(raw))
            fn(copy)
            return code_of(parse_store, json.dumps(copy))

        self.assertEqual(broken(lambda r: r.pop("allocations")), "INVALID_STORE")
        self.assertEqual(broken(lambda r: r.update(next_so=0)), "INVALID_STORE")
        self.assertEqual(broken(lambda r: r["purchase_orders"][0].update(status="shipped")), "INVALID_STORE")
        self.assertEqual(broken(lambda r: r["sales_orders"][0].update(status="received")), "INVALID_STORE")
        self.assertEqual(broken(lambda r: r["lots"][0].update(expires="2026-02-30")), "INVALID_STORE")
        self.assertEqual(broken(lambda r: r["movements"][0].update(kind="teleport")), "INVALID_STORE")
        self.assertEqual(broken(lambda r: r["lots"].append(dict(r["lots"][0]))), "INVALID_STORE")

    def test_H97_a_lot_below_zero_is_refused(self):
        raw = json.loads(serialize_store(busy().data))
        raw["movements"][1]["lots"][0]["qty"] = -9
        raw["movements"][1]["qty"] = -9
        self.assertEqual(code_of(parse_store, json.dumps(raw)), "INVALID_STORE")


if __name__ == "__main__":
    unittest.main()

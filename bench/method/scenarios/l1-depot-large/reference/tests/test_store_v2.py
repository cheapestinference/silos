import json
import os
import tempfile
import unittest

from depot.errors import DepotError
from depot.models import Location, Lot, LotQty, empty_store
from depot.service import Depot
from depot.store import load_store, parse_store, save_store, serialize_store

V1 = {
    "version": 1,
    "items": [
        {"sku": "NUT-M6", "name": "Nut M6", "unit": "box", "reorder_point": 5},
        {"sku": "BOLT-M6", "name": "Hex bolt M6", "unit": "box", "reorder_point": 0},
        {"sku": "GLUE-1", "name": "Wood glue", "unit": "each", "reorder_point": 0},
    ],
    "movements": [
        {"id": "M1", "sku": "NUT-M6", "kind": "receive", "qty": 10, "on": "2026-02-03", "note": ""},
        {"id": "M2", "sku": "BOLT-M6", "kind": "receive", "qty": 20, "on": "2026-02-05", "note": "first"},
        {"id": "M3", "sku": "NUT-M6", "kind": "issue", "qty": -4, "on": "2026-02-06", "note": ""},
        {"id": "M4", "sku": "BOLT-M6", "kind": "adjust", "qty": -1, "on": "2026-02-07", "note": "bent"},
    ],
    "next_movement": 5,
}


def busy() -> Depot:
    d = Depot(empty_store())
    d.add_item("MILK-1", "Milk 1l", reorder_point=4)
    d.add_location("VAN", "Delivery van")
    d.receive("MILK-1", 6, "2026-03-01", expires="2026-03-20")
    d.transfer("MILK-1", 2, "MAIN", "VAN", "2026-03-02")
    d.create_po("Dairy", [("MILK-1", 12)], "2026-03-02")
    d.receive_po("PO1", "MILK-1", 5, "2026-03-03")
    d.create_so("Cafe", [("MILK-1", 3)], "2026-03-03")
    d.allocate("SO1", "2026-03-03")
    d.count("MILK-1", "VAN", 1, "2026-03-04")
    return d


class MigrationTest(unittest.TestCase):
    def test_a_version_1_store_loads_as_version_2(self):
        data = parse_store(json.dumps(V1))
        self.assertEqual(data.version, 2)
        self.assertEqual(data.locations, [Location("MAIN", "Main")])
        self.assertEqual(data.lots, [Lot("L1", "BOLT-M6", "2026-02-05", None), Lot("L2", "NUT-M6", "2026-02-03", None)])
        self.assertEqual((data.next_lot, data.next_movement), (3, 5))
        m3 = data.movements[2]
        self.assertEqual((m3.id, m3.location, m3.lots, m3.ref, m3.qty), ("M3", "MAIN", [LotQty("L2", -4)], "", -4))
        d = Depot(data)
        self.assertEqual(d.on_hand("NUT-M6"), 6)
        self.assertEqual(d.on_hand("BOLT-M6"), 19)
        self.assertEqual([b.lot for b in d.lots("BOLT-M6")], ["L1"])
        self.assertEqual(d.lots("GLUE-1"), [])

    def test_the_next_save_writes_version_2(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "depot.json")
            with open(path, "w", encoding="utf-8") as f:
                json.dump(V1, f)
            d = Depot(load_store(path))
            d.receive("GLUE-1", 2, "2026-03-01")
            save_store(path, d.data)
            with open(path, encoding="utf-8") as f:
                raw = json.load(f)
            self.assertEqual(raw["version"], 2)
            self.assertEqual(raw["lots"][-1]["id"], "L3")
            self.assertEqual(load_store(path), d.data)

    def test_a_broken_version_1_store_is_still_refused(self):
        bad = dict(V1, movements=[dict(V1["movements"][2], qty=-40)])
        with self.assertRaises(DepotError) as cm:
            parse_store(json.dumps(bad))
        self.assertEqual(cm.exception.code, "INVALID_STORE")


class Version2Test(unittest.TestCase):
    def test_a_busy_store_round_trips(self):
        d = busy()
        text = serialize_store(d.data)
        raw = json.loads(text)
        self.assertEqual(list(raw), [
            "version", "items", "locations", "lots", "movements", "purchase_orders", "sales_orders",
            "allocations", "counts", "next_movement", "next_lot", "next_transfer", "next_po", "next_so", "next_count",
        ])
        self.assertEqual(parse_store(text), d.data)
        again = Depot(parse_store(text))
        self.assertEqual(again.transfer("MILK-1", 1, "MAIN", "VAN", "2026-03-05").id, "T2")
        self.assertEqual(again.create_po("Dairy", [("MILK-1", 1)], "2026-03-05").id, "PO2")
        self.assertEqual(again.create_so("Cafe", [("MILK-1", 1)], "2026-03-05").id, "SO2")
        self.assertEqual(again.count("MILK-1", "VAN", 2, "2026-03-05").id, "C2")

    def test_broken_version_2_stores_are_refused(self):
        raw = json.loads(serialize_store(busy().data))
        parse_store(json.dumps(raw))

        def variant(fn):
            copy = json.loads(json.dumps(raw))
            fn(copy)
            return json.dumps(copy)

        variants = [
            variant(lambda r: r.update(version=3)),
            variant(lambda r: r.pop("counts")),
            variant(lambda r: r.update(next_lot=0)),
            variant(lambda r: r.update(locations=[loc for loc in r["locations"] if loc["code"] != "VAN"])),
            variant(lambda r: r.update(locations=[loc for loc in r["locations"] if loc["code"] != "MAIN"])),
            variant(lambda r: r["movements"][0].update(location="ROOF")),
            variant(lambda r: r["movements"][0]["lots"][0].update(lot="L99")),
            variant(lambda r: r["movements"][0].update(qty=5)),
            variant(lambda r: r["movements"][1].update(kind="steal")),
            variant(lambda r: r["lots"].append(dict(r["lots"][0]))),
            variant(lambda r: r["lots"][0].update(expires="soon")),
            variant(lambda r: r["purchase_orders"][0].update(status="lost")),
            variant(lambda r: r["purchase_orders"][0]["lines"][0].update(received=99)),
            variant(lambda r: r["sales_orders"][0].update(location="ROOF")),
            variant(lambda r: r["allocations"][0].update(so="SO9")),
            variant(lambda r: r["allocations"][0].update(qty=999)),
            variant(lambda r: r["counts"][0].update(sku="TEA")),
            variant(lambda r: r["movements"].append(dict(r["movements"][1], id="M99", qty=-50, lots=[{"lot": "L1", "qty": -50}]))),
        ]
        for text in variants:
            with self.assertRaises(DepotError) as cm:
                parse_store(text)
            self.assertEqual(cm.exception.code, "INVALID_STORE", text[:80])


if __name__ == "__main__":
    unittest.main()

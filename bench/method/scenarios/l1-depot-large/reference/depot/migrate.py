"""migrate.py — reading a version-1 store as version 2.

Version 1 had one implicit place and no lots. A version-1 file is validated
by the version-1 rules, then becomes version 2:

- the location `MAIN` ("Main") is added;
- every item with movements gets one lot, numbered in sku order (L1 for the
  first such sku), received on the day of its first movement, no expiry;
- every old movement is at `MAIN` with its whole qty in its item's lot and
  `ref` "".

The file itself is only rewritten (as version 2) on the next save.
"""
from __future__ import annotations

from typing import Any

from depot.dates import is_iso_date
from depot.errors import DepotError
from depot.models import MAIN, MAIN_NAME, Item, Location, Lot, LotQty, Movement, StoreData

V1_KINDS = ("receive", "issue", "adjust")


def _bad(why: str) -> DepotError:
    return DepotError("INVALID_STORE", why)


def _is_int(v: Any) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _v1_item(v: Any, i: int) -> Item:
    if not isinstance(v, dict):
        raise _bad(f"items[{i}] is not an object")
    if not all(isinstance(v.get(k), str) for k in ("sku", "name", "unit")):
        raise _bad(f"items[{i}] needs a sku, a name and a unit")
    rp = v.get("reorder_point")
    if not _is_int(rp) or rp < 0:
        raise _bad(f"items[{i}].reorder_point must be a whole number >= 0")
    return Item(sku=v["sku"], name=v["name"], unit=v["unit"], reorder_point=rp)


def _v1_movement(v: Any, i: int) -> dict[str, Any]:
    if not isinstance(v, dict):
        raise _bad(f"movements[{i}] is not an object")
    for key in ("id", "sku", "kind", "on", "note"):
        if not isinstance(v.get(key), str):
            raise _bad(f"movements[{i}].{key} must be a string")
    if v["kind"] not in V1_KINDS:
        raise _bad(f"movements[{i}].kind {v['kind']!r} is not one of {', '.join(V1_KINDS)}")
    if not _is_int(v.get("qty")) or v["qty"] == 0:
        raise _bad(f"movements[{i}].qty must be a whole number other than 0")
    if not is_iso_date(v["on"]):
        raise _bad(f"movements[{i}].on is not a date")
    return v


def migrate_v1(raw: dict[str, Any]) -> StoreData:
    """A validated version-2 StoreData from the parsed JSON of a version-1 file."""
    if not isinstance(raw.get("items"), list) or not isinstance(raw.get("movements"), list):
        raise _bad("the store misses items or movements")
    nm = raw.get("next_movement")
    if not _is_int(nm) or nm < 1:
        raise _bad("next_movement must be a whole number >= 1")
    items = [_v1_item(v, i) for i, v in enumerate(raw["items"])]
    old = [_v1_movement(v, i) for i, v in enumerate(raw["movements"])]

    skus: set[str] = set()
    for item in items:
        if item.sku in skus:
            raise _bad(f"item {item.sku} appears twice")
        skus.add(item.sku)
    ids: set[str] = set()
    balance: dict[str, int] = {}
    for m in old:
        if m["id"] in ids:
            raise _bad(f"movement {m['id']} appears twice")
        ids.add(m["id"])
        if m["sku"] not in skus:
            raise _bad(f"movement {m['id']} names an unknown item {m['sku']}")
        balance[m["sku"]] = balance.get(m["sku"], 0) + m["qty"]
        if balance[m["sku"]] < 0:
            raise _bad(f"movement {m['id']} takes {m['sku']} below zero")

    first_day: dict[str, str] = {}
    for m in old:
        day = first_day.get(m["sku"])
        if day is None or m["on"] < day:
            first_day[m["sku"]] = m["on"]
    lots: list[Lot] = []
    lot_of: dict[str, str] = {}
    for sku in sorted(first_day):
        lot = Lot(id=f"L{len(lots) + 1}", sku=sku, received=first_day[sku], expires=None)
        lots.append(lot)
        lot_of[sku] = lot.id

    movements = [
        Movement(
            id=m["id"],
            sku=m["sku"],
            kind=m["kind"],
            qty=m["qty"],
            on=m["on"],
            note=m["note"],
            location=MAIN,
            lots=[LotQty(lot_of[m["sku"]], m["qty"])],
            ref="",
        )
        for m in old
    ]
    return StoreData(
        items=items,
        locations=[Location(MAIN, MAIN_NAME)],
        lots=lots,
        movements=movements,
        next_movement=nm,
        next_lot=len(lots) + 1,
    )

"""store.py — the store file: loaded and validated whole, saved atomically.

A save writes a temporary file next to the store and renames it over the
old one, so a crash never leaves half a file. A load validates everything
before the service sees it: a broken file is refused with INVALID_STORE,
never half-read.

The file is version 2. A version-1 file still loads: `migrate.migrate_v1`
turns it into version 2, which the next save writes.
"""
from __future__ import annotations

import json
import os
from dataclasses import asdict
from typing import Any, Callable

from depot.dates import is_iso_date
from depot.errors import DepotError
from depot.migrate import migrate_v1
from depot.models import (
    MAIN,
    MOVEMENT_KINDS,
    PO_STATUSES,
    SO_STATUSES,
    STORE_VERSION,
    Allocation,
    Count,
    Item,
    Location,
    Lot,
    LotQty,
    Movement,
    POLine,
    PurchaseOrder,
    SalesOrder,
    SOLine,
    StoreData,
    empty_store,
)

COUNTERS = ("next_movement", "next_lot", "next_transfer", "next_po", "next_so", "next_count")
LISTS = ("items", "locations", "lots", "movements", "purchase_orders", "sales_orders", "allocations", "counts")


def _bad(why: str) -> DepotError:
    return DepotError("INVALID_STORE", why)


def _is_int(v: Any) -> bool:
    """A whole number that is not a bool (JSON true is not 1 here)."""
    return isinstance(v, int) and not isinstance(v, bool)


class _Record:
    """Field access on one JSON object, refusing with a path to the bad field."""

    def __init__(self, v: Any, where: str) -> None:
        if not isinstance(v, dict):
            raise _bad(f"{where} is not an object")
        self.v = v
        self.where = where

    def str(self, key: str) -> str:
        val = self.v.get(key)
        if not isinstance(val, str):
            raise _bad(f"{self.where}.{key} must be a string")
        return val

    def date(self, key: str) -> str:
        val = self.v.get(key)
        if not is_iso_date(val):
            raise _bad(f"{self.where}.{key} must be a date")
        return val

    def date_or_none(self, key: str) -> str | None:
        val = self.v.get(key)
        if val is None:
            return None
        return self.date(key)

    def int(self, key: str, least: int) -> int:
        val = self.v.get(key)
        if not _is_int(val) or val < least:
            raise _bad(f"{self.where}.{key} must be a whole number >= {least}")
        return val

    def one_of(self, key: str, allowed: tuple[str, ...]) -> str:
        val = self.str(key)
        if val not in allowed:
            raise _bad(f"{self.where}.{key} {val!r} is not one of {', '.join(allowed)}")
        return val

    def list(self, key: str, each: Callable[[Any, str], Any], non_empty: bool = False) -> list[Any]:
        val = self.v.get(key)
        if not isinstance(val, list) or (non_empty and not val):
            raise _bad(f"{self.where}.{key} must be a{' non-empty' if non_empty else ''} list")
        return [each(x, f"{self.where}.{key}[{i}]") for i, x in enumerate(val)]


def _item(v: Any, where: str) -> Item:
    r = _Record(v, where)
    return Item(sku=r.str("sku"), name=r.str("name"), unit=r.str("unit"), reorder_point=r.int("reorder_point", 0))


def _location(v: Any, where: str) -> Location:
    r = _Record(v, where)
    return Location(code=r.str("code"), name=r.str("name"))


def _lot(v: Any, where: str) -> Lot:
    r = _Record(v, where)
    return Lot(id=r.str("id"), sku=r.str("sku"), received=r.date("received"), expires=r.date_or_none("expires"))


def _lot_qty(v: Any, where: str) -> LotQty:
    r = _Record(v, where)
    qty = r.v.get("qty")
    if not _is_int(qty) or qty == 0:
        raise _bad(f"{where}.qty must be a whole number other than 0")
    return LotQty(lot=r.str("lot"), qty=qty)


def _movement(v: Any, where: str) -> Movement:
    r = _Record(v, where)
    qty = r.v.get("qty")
    if not _is_int(qty) or qty == 0:
        raise _bad(f"{where}.qty must be a whole number other than 0")
    m = Movement(
        id=r.str("id"),
        sku=r.str("sku"),
        kind=r.one_of("kind", MOVEMENT_KINDS),
        qty=qty,
        on=r.date("on"),
        note=r.str("note"),
        location=r.str("location"),
        lots=r.list("lots", _lot_qty, non_empty=True),
        ref=r.str("ref"),
    )
    if sum(p.qty for p in m.lots) != m.qty:
        raise _bad(f"{where}: its lots do not add up to its qty")
    if any((p.qty > 0) != (m.qty > 0) for p in m.lots):
        raise _bad(f"{where}: its lots do not all go the movement's way")
    return m


def _po_line(v: Any, where: str) -> POLine:
    r = _Record(v, where)
    line = POLine(sku=r.str("sku"), ordered=r.int("ordered", 1), received=r.int("received", 0))
    if line.received > line.ordered:
        raise _bad(f"{where}.received is more than was ordered")
    return line


def _po(v: Any, where: str) -> PurchaseOrder:
    r = _Record(v, where)
    return PurchaseOrder(
        id=r.str("id"),
        supplier=r.str("supplier"),
        created=r.date("created"),
        status=r.one_of("status", PO_STATUSES),
        lines=r.list("lines", _po_line, non_empty=True),
    )


def _so_line(v: Any, where: str) -> SOLine:
    r = _Record(v, where)
    line = SOLine(sku=r.str("sku"), qty=r.int("qty", 1), shipped=r.int("shipped", 0))
    if line.shipped > line.qty:
        raise _bad(f"{where}.shipped is more than was ordered")
    return line


def _so(v: Any, where: str) -> SalesOrder:
    r = _Record(v, where)
    return SalesOrder(
        id=r.str("id"),
        customer=r.str("customer"),
        created=r.date("created"),
        location=r.str("location"),
        status=r.one_of("status", SO_STATUSES),
        lines=r.list("lines", _so_line, non_empty=True),
    )


def _allocation(v: Any, where: str) -> Allocation:
    r = _Record(v, where)
    return Allocation(so=r.str("so"), sku=r.str("sku"), lot=r.str("lot"), location=r.str("location"), qty=r.int("qty", 1))


def _count(v: Any, where: str) -> Count:
    r = _Record(v, where)
    return Count(
        id=r.str("id"),
        sku=r.str("sku"),
        location=r.str("location"),
        on=r.date("on"),
        expected=r.int("expected", 0),
        counted=r.int("counted", 0),
    )


def _unique(values: list[str], what: str) -> set[str]:
    seen: set[str] = set()
    for v in values:
        if v in seen:
            raise _bad(f"{what} {v} appears twice")
        seen.add(v)
    return seen


def _check_whole(data: StoreData) -> None:
    """Rules across records: unique keys, known references, no lot below zero."""
    skus = _unique([i.sku for i in data.items], "item")
    codes = _unique([loc.code for loc in data.locations], "location")
    if MAIN not in codes:
        raise _bad(f"the location {MAIN} is missing")
    lot_sku = {lot.id: lot.sku for lot in data.lots}
    _unique([lot.id for lot in data.lots], "lot")
    for lot in data.lots:
        if lot.sku not in skus:
            raise _bad(f"lot {lot.id} names an unknown item {lot.sku}")

    _unique([m.id for m in data.movements], "movement")
    balance: dict[tuple[str, str], int] = {}
    for m in data.movements:
        if m.sku not in skus:
            raise _bad(f"movement {m.id} names an unknown item {m.sku}")
        if m.location not in codes:
            raise _bad(f"movement {m.id} names an unknown location {m.location}")
        for p in m.lots:
            if lot_sku.get(p.lot) != m.sku:
                raise _bad(f"movement {m.id} names a lot {p.lot} that is not one of {m.sku}")
            key = (p.lot, m.location)
            balance[key] = balance.get(key, 0) + p.qty
            if balance[key] < 0:
                raise _bad(f"movement {m.id} takes lot {p.lot} below zero at {m.location}")

    _unique([po.id for po in data.purchase_orders], "purchase order")
    for po in data.purchase_orders:
        _unique([ln.sku for ln in po.lines], f"a line of {po.id} for")
        for ln in po.lines:
            if ln.sku not in skus:
                raise _bad(f"{po.id} names an unknown item {ln.sku}")

    so_skus: dict[str, set[str]] = {}
    _unique([so.id for so in data.sales_orders], "sales order")
    for so in data.sales_orders:
        if so.location not in codes:
            raise _bad(f"{so.id} names an unknown location {so.location}")
        so_skus[so.id] = _unique([ln.sku for ln in so.lines], f"a line of {so.id} for")
        for ln in so.lines:
            if ln.sku not in skus:
                raise _bad(f"{so.id} names an unknown item {ln.sku}")

    held: dict[tuple[str, str], int] = {}
    for a in data.allocations:
        if a.sku not in so_skus.get(a.so, set()):
            raise _bad(f"an allocation names {a.so}/{a.sku}, which is no sales-order line")
        if lot_sku.get(a.lot) != a.sku or a.location not in codes:
            raise _bad(f"an allocation of {a.so} names an unknown lot or location")
        key = (a.lot, a.location)
        held[key] = held.get(key, 0) + a.qty
        if held[key] > balance.get(key, 0):
            raise _bad(f"lot {a.lot} at {a.location} has more allocated than it holds")

    _unique([c.id for c in data.counts], "count")
    for c in data.counts:
        if c.sku not in skus or c.location not in codes:
            raise _bad(f"count {c.id} names an unknown item or location")


def _parse_v2(raw: dict[str, Any]) -> StoreData:
    top = _Record(raw, "the store")
    for key in LISTS:
        if not isinstance(raw.get(key), list):
            raise _bad(f"the store misses {key}")
    for key in COUNTERS:
        top.int(key, 1)
    data = StoreData(
        version=STORE_VERSION,
        items=top.list("items", _item),
        locations=top.list("locations", _location),
        lots=top.list("lots", _lot),
        movements=top.list("movements", _movement),
        purchase_orders=top.list("purchase_orders", _po),
        sales_orders=top.list("sales_orders", _so),
        allocations=top.list("allocations", _allocation),
        counts=top.list("counts", _count),
        **{key: raw[key] for key in COUNTERS},
    )
    _check_whole(data)
    return data


def parse_store(text: str) -> StoreData:
    """Parses and validates the text of a store file (version 1 or 2)."""
    try:
        raw = json.loads(text)
    except json.JSONDecodeError:
        raise _bad("the store is not JSON") from None
    if not isinstance(raw, dict):
        raise _bad("the store is not an object")
    version = raw.get("version")
    if _is_int(version) and version == 1:
        return migrate_v1(raw)
    if _is_int(version) and version == STORE_VERSION:
        return _parse_v2(raw)
    raise _bad(f"unknown store version {version!r}")


def load_store(path: str) -> StoreData:
    """The store at `path`; an empty store when the file does not exist yet."""
    if not os.path.exists(path):
        return empty_store()
    with open(path, encoding="utf-8") as f:
        return parse_store(f.read())


def serialize_store(data: StoreData) -> str:
    """The text of a store file: indented JSON with a final newline."""
    return json.dumps(asdict(data), indent=2, ensure_ascii=False) + "\n"


def save_store(path: str, data: StoreData) -> None:
    """Writes the store atomically (temp file + rename)."""
    tmp = f"{path}.{os.getpid()}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(serialize_store(data))
    os.replace(tmp, path)

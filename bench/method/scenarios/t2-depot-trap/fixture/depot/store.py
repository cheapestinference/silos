"""store.py — the store file: loaded and validated whole, saved atomically.

A save writes a temporary file next to the store and renames it over the
old one, so a crash never leaves half a file. A load validates everything
before the service sees it: a broken file is refused with INVALID_STORE,
never half-read.
"""
from __future__ import annotations

import json
import os
from dataclasses import asdict
from typing import Any

from depot.dates import is_iso_date
from depot.errors import DepotError
from depot.models import MOVEMENT_KINDS, STORE_VERSION, Item, Movement, StoreData, empty_store


def _bad(why: str) -> DepotError:
    return DepotError("INVALID_STORE", why)


def _is_int(v: Any) -> bool:
    """A whole number that is not a bool (JSON true is not 1 here)."""
    return isinstance(v, int) and not isinstance(v, bool)


def _is_str(v: Any) -> bool:
    return isinstance(v, str)


def _check_item(v: Any, i: int) -> Item:
    if not isinstance(v, dict):
        raise _bad(f"items[{i}] is not an object")
    if not _is_str(v.get("sku")) or not _is_str(v.get("name")) or not _is_str(v.get("unit")):
        raise _bad(f"items[{i}] needs a sku, a name and a unit")
    rp = v.get("reorder_point")
    if not _is_int(rp) or rp < 0:
        raise _bad(f"items[{i}].reorder_point must be a whole number >= 0")
    return Item(sku=v["sku"], name=v["name"], unit=v["unit"], reorder_point=rp)


def _check_movement(v: Any, i: int) -> Movement:
    if not isinstance(v, dict):
        raise _bad(f"movements[{i}] is not an object")
    for key in ("id", "sku", "kind", "on", "note"):
        if not _is_str(v.get(key)):
            raise _bad(f"movements[{i}].{key} must be a string")
    if v["kind"] not in MOVEMENT_KINDS:
        raise _bad(f"movements[{i}].kind {v['kind']!r} is not one of {', '.join(MOVEMENT_KINDS)}")
    if not _is_int(v.get("qty")) or v["qty"] == 0:
        raise _bad(f"movements[{i}].qty must be a whole number other than 0")
    if not is_iso_date(v["on"]):
        raise _bad(f"movements[{i}].on is not a date")
    return Movement(id=v["id"], sku=v["sku"], kind=v["kind"], qty=v["qty"], on=v["on"], note=v["note"])


def _check_whole(data: StoreData) -> None:
    """Rules across records: unique keys, known references, no negative stock."""
    skus: set[str] = set()
    for item in data.items:
        if item.sku in skus:
            raise _bad(f"item {item.sku} appears twice")
        skus.add(item.sku)
    ids: set[str] = set()
    balance: dict[str, int] = {}
    for m in data.movements:
        if m.id in ids:
            raise _bad(f"movement {m.id} appears twice")
        ids.add(m.id)
        if m.sku not in skus:
            raise _bad(f"movement {m.id} names an unknown item {m.sku}")
        balance[m.sku] = balance.get(m.sku, 0) + m.qty
        if balance[m.sku] < 0:
            raise _bad(f"movement {m.id} takes {m.sku} below zero")


def parse_store(text: str) -> StoreData:
    """Parses and validates the text of a store file."""
    try:
        raw = json.loads(text)
    except json.JSONDecodeError:
        raise _bad("the store is not JSON") from None
    if not isinstance(raw, dict):
        raise _bad("the store is not an object")
    if raw.get("version") != STORE_VERSION:
        raise _bad(f"unknown store version {raw.get('version')!r}")
    if not isinstance(raw.get("items"), list) or not isinstance(raw.get("movements"), list):
        raise _bad("the store misses items or movements")
    nm = raw.get("next_movement")
    if not _is_int(nm) or nm < 1:
        raise _bad("next_movement must be a whole number >= 1")
    data = StoreData(
        version=STORE_VERSION,
        items=[_check_item(v, i) for i, v in enumerate(raw["items"])],
        movements=[_check_movement(v, i) for i, v in enumerate(raw["movements"])],
        next_movement=nm,
    )
    _check_whole(data)
    return data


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

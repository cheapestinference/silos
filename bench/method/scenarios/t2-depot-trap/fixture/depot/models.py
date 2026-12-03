"""models.py — the data model of the store file.

Plain dataclasses: the store module turns them into JSON and back, the
Depot service applies every rule to them.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from depot.dates import ISODate

STORE_VERSION = 1

#: what a movement records: a delivery in, a pick out, or a correction
MOVEMENT_KINDS = ("receive", "issue", "adjust")


@dataclass
class Item:
    """A stock-keeping unit."""

    sku: str
    name: str
    #: what one unit of it is: `each`, `box`, `kg`, ...
    unit: str = "each"
    #: listed as low stock at or below this many on hand (0 = never)
    reorder_point: int = 0


@dataclass
class Movement:
    """One change to the quantity on hand of an item.

    `qty` is signed: a receipt adds (> 0), an issue takes (< 0), an
    adjustment does either. The quantity on hand is the sum of them.
    """

    id: str
    sku: str
    kind: str
    qty: int
    on: ISODate
    note: str = ""


@dataclass
class StoreData:
    """Everything the store file holds."""

    version: int = STORE_VERSION
    items: list[Item] = field(default_factory=list)
    movements: list[Movement] = field(default_factory=list)
    #: the number the next movement id takes (`M<n>`)
    next_movement: int = 1


def empty_store() -> StoreData:
    """A store with nothing in it."""
    return StoreData()

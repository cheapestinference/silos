"""models.py — the data model of the store file (version 2).

Plain dataclasses: the store module turns them into JSON and back, the
Depot service applies every rule to them. Records that are only computed
(balances, report rows, a transfer's summary) live here too, so callers
import every shape from one place.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from depot.dates import ISODate

STORE_VERSION = 2

#: the location every store has
MAIN = "MAIN"
MAIN_NAME = "Main"

#: what a movement records
MOVEMENT_KINDS = ("receive", "issue", "adjust", "transfer-out", "transfer-in", "ship", "count")

PO_STATUSES = ("open", "partial", "received", "closed", "cancelled")
SO_STATUSES = ("open", "partial", "shipped", "cancelled")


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
class Location:
    """A place stock sits: a warehouse, a van, a shelf."""

    code: str
    name: str


@dataclass
class Lot:
    """One arrival of stock of an item. Its quantity lives in the movements."""

    id: str
    sku: str
    received: ISODate
    #: usable through this day; None = never expires
    expires: ISODate | None = None


@dataclass
class LotQty:
    """How much of one lot a movement (or transfer) touched."""

    lot: str
    qty: int


@dataclass
class Movement:
    """One change to the stock of an item at one location.

    `qty` is signed: additions > 0, removals < 0. `lots` splits it over the
    lots it touched, with the same sign, summing to `qty`.
    """

    id: str
    sku: str
    kind: str
    qty: int
    on: ISODate
    note: str = ""
    location: str = MAIN
    lots: list[LotQty] = field(default_factory=list)
    #: the transfer, order or count that caused it; "" for a plain movement
    ref: str = ""


@dataclass
class Transfer:
    """What `Depot.transfer` did (the movements are the record)."""

    id: str
    sku: str
    qty: int
    source: str
    dest: str
    on: ISODate
    lots: list[LotQty] = field(default_factory=list)


@dataclass
class POLine:
    sku: str
    ordered: int
    received: int = 0

    @property
    def outstanding(self) -> int:
        return self.ordered - self.received


@dataclass
class PurchaseOrder:
    id: str
    supplier: str
    created: ISODate
    status: str = "open"
    lines: list[POLine] = field(default_factory=list)


@dataclass
class SOLine:
    sku: str
    qty: int
    shipped: int = 0


@dataclass
class SalesOrder:
    id: str
    customer: str
    created: ISODate
    location: str = MAIN
    status: str = "open"
    lines: list[SOLine] = field(default_factory=list)


@dataclass
class Allocation:
    """Stock of one lot at one location held for a sales order's line."""

    so: str
    sku: str
    lot: str
    location: str
    qty: int


@dataclass
class Count:
    """A cycle count of one item at one location."""

    id: str
    sku: str
    location: str
    on: ISODate
    expected: int
    counted: int

    @property
    def variance(self) -> int:
        return self.counted - self.expected


@dataclass
class LotBalance:
    """The stock of one lot at one location."""

    lot: str
    sku: str
    location: str
    expires: ISODate | None
    qty: int
    allocated: int = 0

    @property
    def free(self) -> int:
        return self.qty - self.allocated


@dataclass
class StockRow:
    sku: str
    on_hand: int
    allocated: int
    available: int
    expired: int
    on_order: int


@dataclass
class ReorderRow:
    sku: str
    available: int
    on_order: int
    reorder_point: int
    suggested: int


@dataclass
class StoreData:
    """Everything the store file holds."""

    version: int = STORE_VERSION
    items: list[Item] = field(default_factory=list)
    locations: list[Location] = field(default_factory=list)
    lots: list[Lot] = field(default_factory=list)
    movements: list[Movement] = field(default_factory=list)
    purchase_orders: list[PurchaseOrder] = field(default_factory=list)
    sales_orders: list[SalesOrder] = field(default_factory=list)
    allocations: list[Allocation] = field(default_factory=list)
    counts: list[Count] = field(default_factory=list)
    #: the numbers the next ids take (`M<n>`, `L<n>`, `T<n>`, `PO<n>`, `SO<n>`, `C<n>`)
    next_movement: int = 1
    next_lot: int = 1
    next_transfer: int = 1
    next_po: int = 1
    next_so: int = 1
    next_count: int = 1


def empty_store() -> StoreData:
    """A store with nothing in it but the MAIN location."""
    return StoreData(locations=[Location(MAIN, MAIN_NAME)])

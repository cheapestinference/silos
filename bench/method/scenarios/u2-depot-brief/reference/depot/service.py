"""service.py — the Depot: every rule of the inventory, over one StoreData.

It never reads the clock: every operation that depends on the day takes it
as an argument. Checks run in a fixed order so a caller always gets the same
code for the same mistake: the day, then unknown ids, then the arguments,
then the order of movements in time, then stock.
"""
from __future__ import annotations

import re

from depot.dates import ISODate, add_days, check_date, compare_dates
from depot.errors import DepotError
from depot.models import Item, Movement, StoreData

SKU_RE = re.compile(r"^[A-Z0-9][A-Z0-9-]{1,19}$")
UNIT_RE = re.compile(r"^[a-z]{1,12}$")

#: usage is averaged over this many days, the as-of day included
COVER_WINDOW_DAYS = 30
#: short-cover lists items with at most this many days of cover
SHORT_COVER_DAYS = 14


def _is_int(v: object) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _id_number(record_id: str) -> int:
    """The number of an id like `M12`, for ordering."""
    digits = record_id.lstrip("ABCDEFGHIJKLMNOPQRSTUVWXYZ")
    return int(digits) if digits.isdigit() else 0


class Depot:
    """The inventory. Mutates the StoreData it was given: save it to persist."""

    def __init__(self, data: StoreData) -> None:
        self.data = data

    # ── items ──────────────────────────────────────────────────────────────
    def items(self) -> list[Item]:
        """Every item, by sku."""
        return sorted(self.data.items, key=lambda i: i.sku)

    def item(self, sku: str) -> Item:
        """The item with that sku; NO_SUCH_ITEM otherwise."""
        for i in self.data.items:
            if i.sku == sku:
                return i
        raise DepotError("NO_SUCH_ITEM", f"no item {sku}")

    def add_item(self, sku: str, name: str, unit: str = "each", reorder_point: int = 0) -> Item:
        """Adds an item to the catalog, with nothing on hand."""
        if not isinstance(sku, str) or not SKU_RE.match(sku):
            raise DepotError("INVALID_ARGUMENT", f"sku must be 2-20 capitals, digits or dashes, got {sku!r}")
        if not isinstance(name, str) or not name.strip():
            raise DepotError("INVALID_ARGUMENT", "an item needs a name")
        if not isinstance(unit, str) or not UNIT_RE.match(unit):
            raise DepotError("INVALID_ARGUMENT", f"unit must be a lowercase word, got {unit!r}")
        if not _is_int(reorder_point) or reorder_point < 0:
            raise DepotError("INVALID_ARGUMENT", "reorder point must be a whole number >= 0")
        if any(i.sku == sku for i in self.data.items):
            raise DepotError("DUPLICATE", f"item {sku} already exists")
        item = Item(sku=sku, name=name.strip(), unit=unit, reorder_point=reorder_point)
        self.data.items.append(item)
        return item

    def set_reorder_point(self, sku: str, reorder_point: int) -> Item:
        """Changes the level at or below which the item is low on stock."""
        item = self.item(sku)
        if not _is_int(reorder_point) or reorder_point < 0:
            raise DepotError("INVALID_ARGUMENT", "reorder point must be a whole number >= 0")
        item.reorder_point = reorder_point
        return item

    def rename_item(self, sku: str, name: str) -> Item:
        """Gives an item a new name; its sku never changes."""
        item = self.item(sku)
        if not isinstance(name, str) or not name.strip():
            raise DepotError("INVALID_ARGUMENT", "an item needs a name")
        item.name = name.strip()
        return item

    def search(self, text: str) -> list[Item]:
        """Items whose sku or name contains `text`, ignoring case, by sku."""
        needle = text.strip().casefold()
        if not needle:
            raise DepotError("INVALID_ARGUMENT", "search for something")
        return [i for i in self.items() if needle in i.sku.casefold() or needle in i.name.casefold()]

    # ── movements ──────────────────────────────────────────────────────────
    def history(self, sku: str) -> list[Movement]:
        """Every movement of an item, oldest first."""
        self.item(sku)
        return sorted((m for m in self.data.movements if m.sku == sku), key=lambda m: _id_number(m.id))

    def on_hand(self, sku: str, as_of: ISODate | None = None) -> int:
        """Units on hand: every movement, or those up to and including `as_of`."""
        if as_of is not None:
            check_date(as_of, "as-of")
        self.item(sku)
        return sum(
            m.qty
            for m in self.data.movements
            if m.sku == sku and (as_of is None or compare_dates(m.on, as_of) <= 0)
        )

    def journal(self, since: ISODate | None = None, until: ISODate | None = None) -> list[Movement]:
        """Every movement of every item between two days (both included), by day then id."""
        if since is not None:
            check_date(since, "since")
        if until is not None:
            check_date(until, "until")
        if since is not None and until is not None and compare_dates(since, until) > 0:
            raise DepotError("INVALID_ARGUMENT", f"since ({since}) is after until ({until})")
        picked = [
            m
            for m in self.data.movements
            if (since is None or compare_dates(m.on, since) >= 0) and (until is None or compare_dates(m.on, until) <= 0)
        ]
        return sorted(picked, key=lambda m: (m.on, _id_number(m.id)))

    def _check_qty(self, qty: object, what: str = "qty") -> int:
        if not _is_int(qty) or qty < 1:  # type: ignore[operator]
            raise DepotError("INVALID_ARGUMENT", f"{what} must be a whole number >= 1, got {qty!r}")
        return qty  # type: ignore[return-value]

    def _check_in_order(self, sku: str, today: ISODate) -> None:
        """Movements of an item are recorded in date order: no backdating."""
        days = [m.on for m in self.data.movements if m.sku == sku]
        if days:
            last = max(days)
            if compare_dates(today, last) < 0:
                raise DepotError("INVALID_DATE", f"{sku} already has a movement on {last}; {today} is earlier")

    def _record(self, sku: str, kind: str, qty: int, today: ISODate, note: str) -> Movement:
        m = Movement(id=f"M{self.data.next_movement}", sku=sku, kind=kind, qty=qty, on=today, note=note.strip())
        self.data.next_movement += 1
        self.data.movements.append(m)
        return m

    def receive(self, sku: str, qty: int, today: ISODate, note: str = "") -> Movement:
        """Records a delivery of `qty` units."""
        check_date(today, "today")
        self.item(sku)
        self._check_qty(qty)
        self._check_in_order(sku, today)
        return self._record(sku, "receive", qty, today, note)

    def issue(self, sku: str, qty: int, today: ISODate, note: str = "") -> Movement:
        """Records `qty` units leaving the depot; never more than are on hand."""
        check_date(today, "today")
        self.item(sku)
        self._check_qty(qty)
        self._check_in_order(sku, today)
        have = self.on_hand(sku)
        if qty > have:
            raise DepotError("INSUFFICIENT_STOCK", f"{sku} has {have} on hand, {qty} asked")
        return self._record(sku, "issue", -qty, today, note)

    def adjust(self, sku: str, delta: int, today: ISODate, reason: str) -> Movement:
        """Corrects the quantity on hand by `delta` (either sign); needs a reason."""
        check_date(today, "today")
        self.item(sku)
        if not _is_int(delta) or delta == 0:
            raise DepotError("INVALID_ARGUMENT", f"delta must be a whole number other than 0, got {delta!r}")
        if not isinstance(reason, str) or not reason.strip():
            raise DepotError("INVALID_ARGUMENT", "an adjustment needs a reason")
        self._check_in_order(sku, today)
        have = self.on_hand(sku)
        if have + delta < 0:
            raise DepotError("INSUFFICIENT_STOCK", f"{sku} has {have} on hand, cannot take {-delta}")
        return self._record(sku, "adjust", delta, today, reason)

    # ── reports ────────────────────────────────────────────────────────────
    def _usage(self, sku: str, as_of: ISODate) -> int:
        """Units used in the cover window ending on `as_of`: issues and stock lost to adjustments."""
        since = add_days(as_of, -(COVER_WINDOW_DAYS - 1))
        used = 0
        for m in self.data.movements:
            if m.sku != sku or compare_dates(m.on, since) < 0 or compare_dates(m.on, as_of) > 0:
                continue
            if m.kind == "issue" or (m.kind == "adjust" and m.qty < 0):
                used -= m.qty
        return used

    def days_of_cover(self, sku: str, as_of: ISODate) -> int | None:
        """Whole days the stock on hand at the end of `as_of` lasts at the average
        daily usage of the cover window; None when nothing was used in it."""
        check_date(as_of, "as-of")
        self.item(sku)
        used = self._usage(sku, as_of)
        if used <= 0:
            return None
        have = self.on_hand(sku, as_of)
        return (have * COVER_WINDOW_DAYS) // used

    def short_cover(self, as_of: ISODate) -> list[tuple[Item, int]]:
        """Items with at most SHORT_COVER_DAYS days of cover on `as_of`, by sku."""
        check_date(as_of, "as-of")
        out: list[tuple[Item, int]] = []
        for item in self.items():
            days = self.days_of_cover(item.sku, as_of)
            if days is not None and days <= SHORT_COVER_DAYS:
                out.append((item, days))
        return out

    def low_stock(self) -> list[tuple[Item, int]]:
        """Items with a reorder point and at most that many on hand, by sku."""
        out: list[tuple[Item, int]] = []
        for item in self.items():
            if item.reorder_point > 0:
                have = self.on_hand(item.sku)
                if have <= item.reorder_point:
                    out.append((item, have))
        return out

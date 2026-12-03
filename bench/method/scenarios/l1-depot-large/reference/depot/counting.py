"""counting.py — cycle counts (mixed into Depot).

Someone counts an item at one location; the books follow the shelf. Found
stock arrives as a new lot with no expiry. Missing stock is written off from
free stock first (expired lots first, by pick order) and only then from
allocated stock, taking back the allocations of the newest sales orders
first: an older order keeps its promise longest.
"""
from __future__ import annotations

from typing import TYPE_CHECKING

from depot.checks import id_number, is_int, pick_key
from depot.dates import ISODate, check_date
from depot.errors import DepotError
from depot.models import Count, LotQty

if TYPE_CHECKING:
    from depot.service import Depot


class CountingMixin:
    def counts(self: "Depot", sku: str | None = None) -> list[Count]:
        """Counts by number, optionally of one item."""
        if sku is not None:
            self.item(sku)
        return sorted((c for c in self.data.counts if sku is None or c.sku == sku), key=lambda c: id_number(c.id))

    def count(self: "Depot", sku: str, location: str, counted: int, today: ISODate, note: str = "") -> Count:
        """Records a cycle count and corrects the stock by its variance."""
        check_date(today, "today")
        self.item(sku)
        self.location(location)
        if not is_int(counted) or counted < 0:
            raise DepotError("INVALID_ARGUMENT", f"counted must be a whole number >= 0, got {counted!r}")
        self._check_in_order(sku, today)
        expected = self.on_hand(sku, location=location)
        c = Count(id=f"C{self.data.next_count}", sku=sku, location=location, on=today, expected=expected, counted=counted)
        self.data.next_count += 1
        if c.variance > 0:
            self._receive_into_lot(sku, c.variance, today, note, location, None, "count", c.id)
        elif c.variance < 0:
            parts = self._write_off(sku, location, -c.variance, today)
            self._record(sku, "count", today, note, location, [LotQty(p.lot, -p.qty) for p in parts], c.id)
        self.data.counts.append(c)
        return c

    def _write_off(self: "Depot", sku: str, location: str, qty: int, today: ISODate) -> list[LotQty]:
        """Takes `qty` units: free stock first, then allocated stock (newest orders first)."""
        taken: dict[str, int] = {}
        need = qty
        for b in self._free(sku, location, today, include_expired=True):
            if need == 0:
                break
            take = min(need, b.free)
            taken[b.lot] = taken.get(b.lot, 0) + take
            need -= take
        if need > 0:
            held = [a for a in self.data.allocations if a.sku == sku and a.location == location]
            held.sort(key=lambda a: (pick_key(self._lot(a.lot)), -id_number(a.so)))
            for a in held:
                if need == 0:
                    break
                take = min(need, a.qty)
                a.qty -= take
                taken[a.lot] = taken.get(a.lot, 0) + take
                need -= take
            self.data.allocations = [a for a in self.data.allocations if a.qty > 0]
        lots = sorted(taken, key=lambda lot_id: pick_key(self._lot(lot_id)))
        return [LotQty(lot_id, taken[lot_id]) for lot_id in lots]

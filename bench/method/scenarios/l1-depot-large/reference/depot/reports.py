"""reports.py — stock, expiry and reorder reports (mixed into Depot).

Reports only read: none of them changes the store, not even the release of
expired allocations (they simply do not count allocations on expired lots
as allocated).
"""
from __future__ import annotations

from typing import TYPE_CHECKING

from depot.checks import id_number, is_expired, is_int
from depot.dates import ISODate, add_days, check_date, compare_dates
from depot.errors import DepotError
from depot.models import LotBalance, ReorderRow, StockRow

if TYPE_CHECKING:
    from depot.service import Depot


class ReportsMixin:
    def stock_report(self: "Depot", today: ISODate, location: str | None = None) -> list[StockRow]:
        """One row per item, by sku: on hand, allocated, available, expired, on order."""
        check_date(today, "today")
        if location is not None:
            self.location(location)
        rows: list[StockRow] = []
        for item in self.items():
            on_hand = allocated = expired = 0
            for b in self._stock(item.sku, location):
                on_hand += b.qty
                if is_expired(self._lot(b.lot), today):
                    expired += b.qty
                else:
                    allocated += b.allocated
            rows.append(
                StockRow(
                    sku=item.sku,
                    on_hand=on_hand,
                    allocated=allocated,
                    available=on_hand - allocated - expired,
                    expired=expired,
                    on_order=self.on_order(item.sku),
                )
            )
        return rows

    def expiring(self: "Depot", today: ISODate, days: int = 30, location: str | None = None) -> list[LotBalance]:
        """Stock whose lot expires between today and today + days (both included)."""
        check_date(today, "today")
        if location is not None:
            self.location(location)
        if not is_int(days) or days < 0:
            raise DepotError("INVALID_ARGUMENT", f"days must be a whole number >= 0, got {days!r}")
        last = add_days(today, days)
        out: list[LotBalance] = []
        for item in self.items():
            for b in self._stock(item.sku, location):
                if b.expires is None:
                    continue
                if compare_dates(b.expires, today) >= 0 and compare_dates(b.expires, last) <= 0:
                    out.append(b)
        out.sort(key=lambda b: (b.expires, id_number(b.lot), b.location))
        return out

    def reorder_report(self: "Depot", today: ISODate) -> list[ReorderRow]:
        """Items whose available stock plus what is on order is at or below the reorder point."""
        check_date(today, "today")
        rows: list[ReorderRow] = []
        for item in self.items():
            if item.reorder_point <= 0:
                continue
            available = self.available(item.sku, today)
            on_order = self.on_order(item.sku)
            position = available + on_order
            if position <= item.reorder_point:
                rows.append(
                    ReorderRow(
                        sku=item.sku,
                        available=available,
                        on_order=on_order,
                        reorder_point=item.reorder_point,
                        suggested=2 * item.reorder_point - position,
                    )
                )
        return rows

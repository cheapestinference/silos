"""sales.py — sales orders, allocation and shipping (mixed into Depot).

A sales order asks for stock from one location. Allocation reserves free,
unexpired stock for it lot by lot in pick order (the lots that expire first
go first); shipping issues exactly what is allocated. Allocated stock is not
free: plain issues and transfers cannot take it.

    open ──ship (some lines short)──> partial ──ship (all done)──> shipped
      │                                 │
      └──────────── cancel_so ──────────┴──> cancelled
"""
from __future__ import annotations

from typing import TYPE_CHECKING, Iterable

from depot.checks import check_text, id_number, is_expired, pick_key
from depot.dates import ISODate, check_date
from depot.errors import DepotError
from depot.models import SO_STATUSES, Allocation, LotQty, Movement, SalesOrder, SOLine
from depot.purchasing import check_lines, check_status

if TYPE_CHECKING:
    from depot.service import Depot

#: statuses an order can still be allocated, shipped or cancelled in
ACTIVE = ("open", "partial")


class SalesMixin:
    def sales_order(self: "Depot", so_id: str) -> SalesOrder:
        """The sales order with that id; NO_SUCH_SO otherwise."""
        for so in self.data.sales_orders:
            if so.id == so_id:
                return so
        raise DepotError("NO_SUCH_SO", f"no sales order {so_id}")

    def sales_orders(self: "Depot", status: str | None = None) -> list[SalesOrder]:
        """Sales orders by number, optionally only those with one status."""
        check_status(status, SO_STATUSES)
        sos = [so for so in self.data.sales_orders if status is None or so.status == status]
        return sorted(sos, key=lambda so: id_number(so.id))

    def create_so(
        self: "Depot", customer: str, lines: Iterable[tuple[str, int]], today: ISODate, location: str = "MAIN"
    ) -> SalesOrder:
        """Takes an order from a customer, to ship from `location`."""
        check_date(today, "today")
        pairs = list(lines) if lines is not None else []
        for pair in pairs:
            if isinstance(pair, (tuple, list)) and len(pair) == 2:
                self.item(pair[0])
        self.location(location)
        name = check_text(customer, "the customer")
        pairs = check_lines(self, pairs)
        so = SalesOrder(
            id=f"SO{self.data.next_so}",
            customer=name,
            created=today,
            location=location,
            status="open",
            lines=[SOLine(sku=sku, qty=qty, shipped=0) for sku, qty in pairs],
        )
        self.data.next_so += 1
        self.data.sales_orders.append(so)
        return so

    def allocations(self: "Depot", so_id: str | None = None) -> list[Allocation]:
        """Allocation records, in the order they were first made."""
        if so_id is not None:
            self.sales_order(so_id)
        return [a for a in self.data.allocations if so_id is None or a.so == so_id]

    def _allocated_to(self: "Depot", so_id: str, sku: str) -> int:
        return sum(a.qty for a in self.data.allocations if a.so == so_id and a.sku == sku)

    def _active(self: "Depot", so_id: str, what: str) -> SalesOrder:
        so = self.sales_order(so_id)
        if so.status not in ACTIVE:
            raise DepotError("SO_STATE", f"{so_id} is {so.status}: it cannot be {what}")
        return so

    def _release_expired(self: "Depot", so_id: str, today: ISODate) -> None:
        self.data.allocations = [
            a for a in self.data.allocations if not (a.so == so_id and is_expired(self._lot(a.lot), today))
        ]

    def _hold(self: "Depot", so: SalesOrder, sku: str, lot: str, qty: int) -> None:
        """Adds to the allocation record of (order, sku, lot, location), or makes one."""
        for a in self.data.allocations:
            if a.so == so.id and a.sku == sku and a.lot == lot and a.location == so.location:
                a.qty += qty
                return
        self.data.allocations.append(Allocation(so=so.id, sku=sku, lot=lot, location=so.location, qty=qty))

    def allocate(self: "Depot", so_id: str, today: ISODate) -> list[Allocation]:
        """Reserves what each line still needs, as far as free unexpired stock goes."""
        check_date(today, "today")
        so = self._active(so_id, "allocated")
        self._release_expired(so.id, today)
        made: list[Allocation] = []
        for line in so.lines:
            need = line.qty - line.shipped - self._allocated_to(so.id, line.sku)
            if need <= 0:
                continue
            for b in self._free(line.sku, so.location, today, include_expired=False):
                if need == 0:
                    break
                take = min(need, b.free)
                self._hold(so, line.sku, b.lot, take)
                made.append(Allocation(so=so.id, sku=line.sku, lot=b.lot, location=so.location, qty=take))
                need -= take
        return made

    def ship(self: "Depot", so_id: str, today: ISODate, note: str = "") -> list[Movement]:
        """Ships everything allocated to the order: one movement per line."""
        check_date(today, "today")
        so = self._active(so_id, "shipped")
        live = [a for a in self.data.allocations if a.so == so.id and not is_expired(self._lot(a.lot), today)]
        for sku in sorted({a.sku for a in live}):
            self._check_in_order(sku, today)
        if not live:
            raise DepotError("NOTHING_TO_SHIP", f"nothing is allocated to {so_id}")
        self._release_expired(so.id, today)
        moved: list[Movement] = []
        for line in so.lines:
            mine = sorted((a for a in live if a.sku == line.sku), key=lambda a: pick_key(self._lot(a.lot)))
            if not mine:
                continue
            parts = [LotQty(a.lot, -a.qty) for a in mine]
            moved.append(self._record(line.sku, "ship", today, note, so.location, parts, so.id))
            line.shipped += sum(a.qty for a in mine)
        self.data.allocations = [a for a in self.data.allocations if a.so != so.id]
        so.status = "shipped" if all(ln.shipped == ln.qty for ln in so.lines) else "partial"
        return moved

    def cancel_so(self: "Depot", so_id: str) -> SalesOrder:
        """Cancels an open or partial order and releases what it held."""
        so = self._active(so_id, "cancelled")
        self.data.allocations = [a for a in self.data.allocations if a.so != so.id]
        so.status = "cancelled"
        return so

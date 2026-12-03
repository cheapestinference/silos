"""purchasing.py — purchase orders and their receipts (mixed into Depot).

A purchase order lists what was ordered from a supplier. Stock arrives
against it one line at a time, possibly in several deliveries; each
delivery is a `receive` movement into a new lot that names the order.

    open ──receipt──> partial ──last receipt──> received
      │                  │
    cancel_po          close_po
      v                  v
    cancelled          closed
"""
from __future__ import annotations

from typing import TYPE_CHECKING, Iterable

from depot.checks import check_qty, check_text, id_number
from depot.dates import ISODate, check_date
from depot.errors import DepotError
from depot.models import PO_STATUSES, Movement, POLine, PurchaseOrder

if TYPE_CHECKING:
    from depot.service import Depot

#: statuses a PO can still receive in; they also count as on order
RECEIVING = ("open", "partial")


def check_lines(depot: "Depot", lines: Iterable[tuple[str, int]]) -> list[tuple[str, int]]:
    """Order lines: known skus first, then values, then duplicates."""
    try:
        pairs = [(sku, qty) for sku, qty in lines]
    except (TypeError, ValueError):
        raise DepotError("INVALID_ARGUMENT", "lines must be (sku, qty) pairs") from None
    for sku, _ in pairs:
        depot.item(sku)
    if not pairs:
        raise DepotError("INVALID_ARGUMENT", "an order needs at least one line")
    for sku, qty in pairs:
        check_qty(qty, f"the qty of {sku}")
    seen: set[str] = set()
    for sku, _ in pairs:
        if sku in seen:
            raise DepotError("DUPLICATE", f"{sku} appears twice on the order")
        seen.add(sku)
    return pairs


def check_status(status: str | None, allowed: tuple[str, ...]) -> None:
    if status is not None and status not in allowed:
        raise DepotError("INVALID_ARGUMENT", f"status must be one of {', '.join(allowed)}, got {status!r}")


class PurchasingMixin:
    def purchase_order(self: "Depot", po_id: str) -> PurchaseOrder:
        """The purchase order with that id; NO_SUCH_PO otherwise."""
        for po in self.data.purchase_orders:
            if po.id == po_id:
                return po
        raise DepotError("NO_SUCH_PO", f"no purchase order {po_id}")

    def purchase_orders(self: "Depot", status: str | None = None) -> list[PurchaseOrder]:
        """Purchase orders by number, optionally only those with one status."""
        check_status(status, PO_STATUSES)
        pos = [po for po in self.data.purchase_orders if status is None or po.status == status]
        return sorted(pos, key=lambda po: id_number(po.id))

    def create_po(self: "Depot", supplier: str, lines: Iterable[tuple[str, int]], today: ISODate) -> PurchaseOrder:
        """Orders stock from a supplier."""
        check_date(today, "today")
        pairs = list(lines) if lines is not None else []
        for pair in pairs:
            if isinstance(pair, (tuple, list)) and len(pair) == 2:
                self.item(pair[0])
        name = check_text(supplier, "the supplier")
        pairs = check_lines(self, pairs)
        po = PurchaseOrder(
            id=f"PO{self.data.next_po}",
            supplier=name,
            created=today,
            status="open",
            lines=[POLine(sku=sku, ordered=qty, received=0) for sku, qty in pairs],
        )
        self.data.next_po += 1
        self.data.purchase_orders.append(po)
        return po

    def receive_po(
        self: "Depot",
        po_id: str,
        sku: str,
        qty: int,
        today: ISODate,
        location: str = "MAIN",
        expires: ISODate | None = None,
        note: str = "",
    ) -> Movement:
        """Receives `qty` units of one line of a purchase order into a new lot."""
        check_date(today, "today")
        if expires is not None:
            check_date(expires, "expires")
        po = self.purchase_order(po_id)
        self.location(location)
        line = next((ln for ln in po.lines if ln.sku == sku), None)
        if line is None:
            raise DepotError("NOT_ON_PO", f"{sku} is not on {po_id}")
        check_qty(qty)
        self._check_expiry(expires, today)
        if po.status not in RECEIVING:
            raise DepotError("PO_STATE", f"{po_id} is {po.status}: it receives nothing more")
        self._check_in_order(sku, today)
        if qty > line.outstanding:
            raise DepotError("OVER_RECEIPT", f"{po_id} expects {line.outstanding} more of {sku}, {qty} received")
        m = self._receive_into_lot(sku, qty, today, note, location, expires, "receive", po.id)
        line.received += qty
        po.status = "received" if all(ln.outstanding == 0 for ln in po.lines) else "partial"
        return m

    def close_po(self: "Depot", po_id: str) -> PurchaseOrder:
        """Closes a partly received order for good: the rest will not come."""
        po = self.purchase_order(po_id)
        if po.status != "partial":
            raise DepotError("PO_STATE", f"only a partial order can be closed; {po_id} is {po.status}")
        po.status = "closed"
        return po

    def cancel_po(self: "Depot", po_id: str) -> PurchaseOrder:
        """Cancels an order nothing has been received on."""
        po = self.purchase_order(po_id)
        if po.status != "open":
            raise DepotError("PO_STATE", f"only an open order can be cancelled; {po_id} is {po.status}")
        po.status = "cancelled"
        return po

    def on_order(self: "Depot", sku: str) -> int:
        """Units ordered and not received yet, over open and partial orders."""
        self.item(sku)
        return sum(
            ln.outstanding
            for po in self.data.purchase_orders
            if po.status in RECEIVING
            for ln in po.lines
            if ln.sku == sku
        )

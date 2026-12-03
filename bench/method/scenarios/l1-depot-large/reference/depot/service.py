"""service.py — the Depot: every rule of the inventory, over one StoreData.

It never reads the clock: every operation that depends on the day takes it
as an argument. Checks run in a fixed order so a caller always gets the same
code for the same mistake: malformed dates, then unknown records, then the
argument values, then the state of an order, then the order of movements in
time, then quantities. A refused operation changes nothing.

Stock is a ledger. Every unit belongs to a lot (one arrival of stock), sits
at a location, and moves only through movements; the quantity of a lot at a
location is the sum of its movements there. Sales-order allocations hold
part of that quantity; what is left is free.

This module holds the core (items, locations, lots, receipts, issues,
adjustments, transfers); purchasing, sales, counting and reports are mixed
in from their own modules and build on the core's ledger helpers.
"""
from __future__ import annotations

from depot.checks import LOCATION_RE, SKU_RE, UNIT_RE, check_qty, check_text, id_number, is_expired, is_int, pick_key
from depot.counting import CountingMixin
from depot.dates import ISODate, check_date, compare_dates
from depot.errors import DepotError
from depot.models import Item, Location, Lot, LotBalance, LotQty, Movement, StoreData, Transfer
from depot.purchasing import PurchasingMixin
from depot.reports import ReportsMixin
from depot.sales import SalesMixin


class Depot(PurchasingMixin, SalesMixin, CountingMixin, ReportsMixin):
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
        if not is_int(reorder_point) or reorder_point < 0:
            raise DepotError("INVALID_ARGUMENT", "reorder point must be a whole number >= 0")
        if any(i.sku == sku for i in self.data.items):
            raise DepotError("DUPLICATE", f"item {sku} already exists")
        item = Item(sku=sku, name=name.strip(), unit=unit, reorder_point=reorder_point)
        self.data.items.append(item)
        return item

    def set_reorder_point(self, sku: str, reorder_point: int) -> Item:
        """Changes the level at or below which the item is low on stock."""
        item = self.item(sku)
        if not is_int(reorder_point) or reorder_point < 0:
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

    # ── locations ──────────────────────────────────────────────────────────
    def locations(self) -> list[Location]:
        """Every location, by code."""
        return sorted(self.data.locations, key=lambda loc: loc.code)

    def location(self, code: str) -> Location:
        """The location with that code; NO_SUCH_LOCATION otherwise."""
        for loc in self.data.locations:
            if loc.code == code:
                return loc
        raise DepotError("NO_SUCH_LOCATION", f"no location {code}")

    def add_location(self, code: str, name: str) -> Location:
        """Adds a place stock can sit."""
        if not isinstance(code, str) or not LOCATION_RE.match(code):
            raise DepotError("INVALID_ARGUMENT", f"location code must be 1-12 capitals, digits or dashes, got {code!r}")
        clean = check_text(name, "a location's name")
        if any(loc.code == code for loc in self.data.locations):
            raise DepotError("DUPLICATE", f"location {code} already exists")
        loc = Location(code=code, name=clean)
        self.data.locations.append(loc)
        return loc

    # ── lots: the ledger ───────────────────────────────────────────────────
    def _lot(self, lot_id: str) -> Lot:
        for lot in self.data.lots:
            if lot.id == lot_id:
                return lot
        raise KeyError(lot_id)  # the store validation guarantees every reference

    def _new_lot(self, sku: str, today: ISODate, expires: ISODate | None = None) -> Lot:
        lot = Lot(id=f"L{self.data.next_lot}", sku=sku, received=today, expires=expires)
        self.data.next_lot += 1
        self.data.lots.append(lot)
        return lot

    def _balances(self, sku: str, location: str | None = None, as_of: ISODate | None = None) -> dict[tuple[str, str], int]:
        """(lot, location) -> quantity, over the item's movements."""
        out: dict[tuple[str, str], int] = {}
        for m in self.data.movements:
            if m.sku != sku or (location is not None and m.location != location):
                continue
            if as_of is not None and compare_dates(m.on, as_of) > 0:
                continue
            for part in m.lots:
                key = (part.lot, m.location)
                out[key] = out.get(key, 0) + part.qty
        return out

    def _allocated(self, lot_id: str, location: str) -> int:
        return sum(a.qty for a in self.data.allocations if a.lot == lot_id and a.location == location)

    def _stock(self, sku: str, location: str | None = None) -> list[LotBalance]:
        """Every lot and location holding stock of the item, in pick order."""
        rows: list[tuple[Lot, str, int]] = []
        for (lot_id, loc), qty in self._balances(sku, location).items():
            if qty > 0:
                rows.append((self._lot(lot_id), loc, qty))
        rows.sort(key=lambda r: (pick_key(r[0]), r[1]))
        return [
            LotBalance(lot=lot.id, sku=sku, location=loc, expires=lot.expires, qty=qty, allocated=self._allocated(lot.id, loc))
            for lot, loc, qty in rows
        ]

    def lots(self, sku: str, location: str | None = None) -> list[LotBalance]:
        """The item's stock per lot and location, in pick order."""
        self.item(sku)
        if location is not None:
            self.location(location)
        return self._stock(sku, location)

    def _free(self, sku: str, location: str, today: ISODate, include_expired: bool) -> list[LotBalance]:
        """Lots at `location` with free stock, in pick order."""
        return [
            b
            for b in self._stock(sku, location)
            if b.free > 0 and (include_expired or not is_expired(self._lot(b.lot), today))
        ]

    def _plan_take(self, sku: str, location: str, qty: int, today: ISODate, include_expired: bool) -> list[LotQty]:
        """Which lots `qty` free units come from, in pick order; INSUFFICIENT_STOCK if short."""
        parts: list[LotQty] = []
        need = qty
        for b in self._free(sku, location, today, include_expired):
            if need == 0:
                break
            take = min(need, b.free)
            parts.append(LotQty(b.lot, take))
            need -= take
        if need > 0:
            have = qty - need
            raise DepotError("INSUFFICIENT_STOCK", f"{sku} has {have} free at {location}, {qty} asked")
        return parts

    def available(self, sku: str, today: ISODate, location: str | None = None) -> int:
        """Free units in lots not expired on `today`."""
        check_date(today, "today")
        self.item(sku)
        if location is not None:
            self.location(location)
        return sum(b.free for b in self._stock(sku, location) if not is_expired(self._lot(b.lot), today))

    # ── movements ──────────────────────────────────────────────────────────
    def history(self, sku: str) -> list[Movement]:
        """Every movement of an item, oldest first."""
        self.item(sku)
        return sorted((m for m in self.data.movements if m.sku == sku), key=lambda m: id_number(m.id))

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
        return sorted(picked, key=lambda m: (m.on, id_number(m.id)))

    def on_hand(self, sku: str, as_of: ISODate | None = None, location: str | None = None) -> int:
        """Units on hand at one location or all: every movement, or those up to `as_of`."""
        if as_of is not None:
            check_date(as_of, "as-of")
        self.item(sku)
        if location is not None:
            self.location(location)
        return sum(
            m.qty
            for m in self.data.movements
            if m.sku == sku
            and (location is None or m.location == location)
            and (as_of is None or compare_dates(m.on, as_of) <= 0)
        )

    def _check_in_order(self, sku: str, today: ISODate) -> None:
        """Movements of an item are recorded in date order: no backdating."""
        days = [m.on for m in self.data.movements if m.sku == sku]
        if days:
            last = max(days)
            if compare_dates(today, last) < 0:
                raise DepotError("INVALID_DATE", f"{sku} already has a movement on {last}; {today} is earlier")

    def _record(self, sku: str, kind: str, today: ISODate, note: str, location: str, lots: list[LotQty], ref: str = "") -> Movement:
        m = Movement(
            id=f"M{self.data.next_movement}",
            sku=sku,
            kind=kind,
            qty=sum(p.qty for p in lots),
            on=today,
            note=(note or "").strip(),
            location=location,
            lots=lots,
            ref=ref,
        )
        self.data.next_movement += 1
        self.data.movements.append(m)
        return m

    def _check_expiry(self, expires: ISODate | None, today: ISODate) -> None:
        if expires is not None and compare_dates(expires, today) < 0:
            raise DepotError("INVALID_DATE", f"an expiry ({expires}) cannot be before today ({today})")

    def _receive_into_lot(
        self, sku: str, qty: int, today: ISODate, note: str, location: str, expires: ISODate | None, kind: str, ref: str
    ) -> Movement:
        lot = self._new_lot(sku, today, expires)
        return self._record(sku, kind, today, note, location, [LotQty(lot.id, qty)], ref)

    def receive(
        self, sku: str, qty: int, today: ISODate, note: str = "", *, location: str = "MAIN", expires: ISODate | None = None
    ) -> Movement:
        """Records a delivery of `qty` units into a new lot at `location`."""
        check_date(today, "today")
        if expires is not None:
            check_date(expires, "expires")
        self.item(sku)
        self.location(location)
        check_qty(qty)
        self._check_expiry(expires, today)
        self._check_in_order(sku, today)
        return self._receive_into_lot(sku, qty, today, note, location, expires, "receive", "")

    def issue(self, sku: str, qty: int, today: ISODate, note: str = "", *, location: str = "MAIN") -> Movement:
        """Records `qty` units leaving: free stock of unexpired lots, in pick order."""
        check_date(today, "today")
        self.item(sku)
        self.location(location)
        check_qty(qty)
        self._check_in_order(sku, today)
        parts = self._plan_take(sku, location, qty, today, include_expired=False)
        return self._record(sku, "issue", today, note, location, [LotQty(p.lot, -p.qty) for p in parts])

    def adjust(self, sku: str, delta: int, today: ISODate, reason: str, *, location: str = "MAIN") -> Movement:
        """Corrects the stock at `location` by `delta` (either sign); needs a reason.

        A positive delta arrives as a new lot with no expiry; a negative one
        takes free stock in pick order, expired lots included.
        """
        check_date(today, "today")
        self.item(sku)
        self.location(location)
        if not is_int(delta) or delta == 0:
            raise DepotError("INVALID_ARGUMENT", f"delta must be a whole number other than 0, got {delta!r}")
        if not isinstance(reason, str) or not reason.strip():
            raise DepotError("INVALID_ARGUMENT", "an adjustment needs a reason")
        self._check_in_order(sku, today)
        if delta > 0:
            return self._receive_into_lot(sku, delta, today, reason, location, None, "adjust", "")
        parts = self._plan_take(sku, location, -delta, today, include_expired=True)
        return self._record(sku, "adjust", today, reason, location, [LotQty(p.lot, -p.qty) for p in parts])

    def transfer(self, sku: str, qty: int, source: str, dest: str, today: ISODate, note: str = "") -> Transfer:
        """Moves free stock of unexpired lots from one location to another, lots and all."""
        check_date(today, "today")
        self.item(sku)
        self.location(source)
        self.location(dest)
        check_qty(qty)
        if source == dest:
            raise DepotError("SAME_LOCATION", f"a transfer needs two locations, got {source} twice")
        self._check_in_order(sku, today)
        parts = self._plan_take(sku, source, qty, today, include_expired=False)
        tid = f"T{self.data.next_transfer}"
        self.data.next_transfer += 1
        self._record(sku, "transfer-out", today, note, source, [LotQty(p.lot, -p.qty) for p in parts], tid)
        self._record(sku, "transfer-in", today, note, dest, [LotQty(p.lot, p.qty) for p in parts], tid)
        return Transfer(id=tid, sku=sku, qty=qty, source=source, dest=dest, on=today, lots=[LotQty(p.lot, p.qty) for p in parts])

    # ── reports kept from version 1 ────────────────────────────────────────
    def low_stock(self) -> list[tuple[Item, int]]:
        """Items with a reorder point and at most that many on hand, by sku."""
        out: list[tuple[Item, int]] = []
        for item in self.items():
            if item.reorder_point > 0:
                have = self.on_hand(item.sku)
                if have <= item.reorder_point:
                    out.append((item, have))
        return out

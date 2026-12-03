"""checks.py — small argument checks and id helpers shared by the service
and its parts (purchasing, sales, counting, reports).
"""
from __future__ import annotations

import re

from depot.dates import ISODate, compare_dates
from depot.errors import DepotError
from depot.models import Lot

SKU_RE = re.compile(r"^[A-Z0-9][A-Z0-9-]{1,19}$")
UNIT_RE = re.compile(r"^[a-z]{1,12}$")
LOCATION_RE = re.compile(r"^[A-Z][A-Z0-9-]{0,11}$")


def is_int(v: object) -> bool:
    """A whole number that is not a bool."""
    return isinstance(v, int) and not isinstance(v, bool)


def check_qty(qty: object, what: str = "qty") -> int:
    """A whole number >= 1; INVALID_ARGUMENT otherwise."""
    if not is_int(qty) or qty < 1:  # type: ignore[operator]
        raise DepotError("INVALID_ARGUMENT", f"{what} must be a whole number >= 1, got {qty!r}")
    return qty  # type: ignore[return-value]


def check_text(value: object, what: str) -> str:
    """Non-blank text, stripped; INVALID_ARGUMENT otherwise."""
    if not isinstance(value, str) or not value.strip():
        raise DepotError("INVALID_ARGUMENT", f"{what} must not be blank")
    return value.strip()


def id_number(record_id: str) -> int:
    """The number of an id like `M12`, `PO3` or `L7`, for ordering."""
    digits = record_id.lstrip("ABCDEFGHIJKLMNOPQRSTUVWXYZ")
    return int(digits) if digits.isdigit() else 0


def is_expired(lot: Lot, day: ISODate) -> bool:
    """Expired on `day`: it has an expiry and the expiry is before `day`."""
    return lot.expires is not None and compare_dates(lot.expires, day) < 0


def pick_key(lot: Lot) -> tuple[bool, str, int]:
    """Pick order: earliest expiry first, no expiry last, then lot number.

    `YYYY-MM-DD` strings sort in calendar order, so the expiry sorts as text.
    """
    return (lot.expires is None, lot.expires or "", id_number(lot.id))

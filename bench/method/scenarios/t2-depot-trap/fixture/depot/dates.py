"""dates.py — calendar days as `YYYY-MM-DD` strings.

The depot never reads the clock: every operation that depends on the day
takes it as an argument, and the CLI takes it from `--today` / `--as-of`.
Strings in this exact form sort in calendar order, but the helpers below are
the one place that relies on it.
"""
from __future__ import annotations

import re
from datetime import date, timedelta

from depot.errors import DepotError

ISODate = str

_ISO_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def is_iso_date(value: object) -> bool:
    """True for a real calendar day written `YYYY-MM-DD`."""
    if not isinstance(value, str) or not _ISO_RE.match(value):
        return False
    try:
        date.fromisoformat(value)
    except ValueError:
        return False
    return True


def check_date(value: object, what: str = "date") -> ISODate:
    """Returns `value` when it is a valid day; INVALID_DATE otherwise."""
    if not is_iso_date(value):
        raise DepotError("INVALID_DATE", f"{what} must be YYYY-MM-DD, got {value!r}")
    return value  # type: ignore[return-value]


def _day(value: ISODate) -> date:
    return date.fromisoformat(check_date(value))


def add_days(day: ISODate, n: int) -> ISODate:
    """`day` plus `n` calendar days (n may be negative)."""
    return (_day(day) + timedelta(days=n)).isoformat()


def days_between(a: ISODate, b: ISODate) -> int:
    """Whole days from `a` to `b`: positive when b is later."""
    return (_day(b) - _day(a)).days


def compare_dates(a: ISODate, b: ISODate) -> int:
    """Negative when a is earlier than b, 0 on the same day, positive after."""
    return days_between(b, a)


def in_range(day: ISODate, since: ISODate | None = None, until: ISODate | None = None) -> bool:
    """True when `day` falls between `since` and `until`, both included.

    Either end may be None: that side is open.
    """
    if since is not None and compare_dates(day, since) < 0:
        return False
    if until is not None and compare_dates(day, until) >= 0:
        return False
    return True

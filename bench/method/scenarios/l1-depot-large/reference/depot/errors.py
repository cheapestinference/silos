"""errors.py — every refusal of the depot is a DepotError with a code.

The CLI prints `error: <CODE>: <message>` on stderr and exits with status 2,
so scripts can branch on the code without parsing the message.
"""
from __future__ import annotations

ERROR_CODES = (
    "NO_SUCH_ITEM",
    "NO_SUCH_LOCATION",
    "NO_SUCH_PO",
    "NO_SUCH_SO",
    "DUPLICATE",
    "SAME_LOCATION",
    "NOT_ON_PO",
    "PO_STATE",
    "SO_STATE",
    "INSUFFICIENT_STOCK",
    "OVER_RECEIPT",
    "NOTHING_TO_SHIP",
    "INVALID_DATE",
    "INVALID_ARGUMENT",
    "INVALID_STORE",
)


class DepotError(Exception):
    """A refusal: `code` is one of ERROR_CODES, `message` says why."""

    def __init__(self, code: str, message: str) -> None:
        if code not in ERROR_CODES:
            raise ValueError(f"unknown error code {code!r}")
        super().__init__(message)
        self.code = code
        self.message = message

    def __str__(self) -> str:
        return f"{self.code}: {self.message}"

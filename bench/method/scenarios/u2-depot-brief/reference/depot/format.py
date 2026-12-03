"""format.py — the text the CLI prints.

One line per thing, columns separated by two spaces, so the output reads
well and still splits cleanly in a script.
"""
from __future__ import annotations

from depot.models import Item, Movement


def signed(n: int) -> str:
    """`+3`, `-2`: a quantity that changes stock."""
    return f"+{n}" if n > 0 else str(n)


def format_item(item: Item, on_hand: int) -> str:
    """`SKU  name  <n> <unit>` and, with a reorder point, `(reorder at <n>)`."""
    line = f"{item.sku}  {item.name}  {on_hand} {item.unit}"
    if item.reorder_point > 0:
        line += f"  (reorder at {item.reorder_point})"
    return line


def format_movement(m: Movement) -> str:
    """`M3  2026-03-01  issue  -2  <note>` (the note only when there is one)."""
    line = f"{m.id}  {m.on}  {m.kind}  {signed(m.qty)}"
    if m.note:
        line += f"  {m.note}"
    return line


def format_journal(m: Movement) -> str:
    """A movement in the journal: the sku after the date."""
    line = f"{m.id}  {m.on}  {m.sku}  {m.kind}  {signed(m.qty)}"
    if m.note:
        line += f"  {m.note}"
    return line


def format_low(item: Item, on_hand: int) -> str:
    return f"{item.sku}  {on_hand} {item.unit} on hand, reorder at {item.reorder_point}"


def format_cover(item: Item, days: int | None) -> str:
    """`SKU  <n> days of cover`, or `SKU  no recent usage`."""
    if days is None:
        return f"{item.sku}  no recent usage"
    return f"{item.sku}  {days} days of cover"


def lines(rows: list[str], empty: str) -> str:
    """The rows one per line, or a single placeholder when there are none."""
    return "\n".join(rows) if rows else empty

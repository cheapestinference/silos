"""format.py — the text the CLI prints.

One line per thing, columns separated by two spaces, so the output reads
well and still splits cleanly in a script.
"""
from __future__ import annotations

from depot.models import (
    Count,
    Item,
    LotBalance,
    LotQty,
    Movement,
    PurchaseOrder,
    ReorderRow,
    SalesOrder,
    StockRow,
    Transfer,
)


def signed(n: int) -> str:
    """`+3`, `-2`: a quantity that changes stock."""
    return f"+{n}" if n > 0 else str(n)


def plural(n: int, word: str) -> str:
    return f"{n} {word}" if n == 1 else f"{n} {word}s"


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


def format_lot(b: LotBalance, unit: str) -> str:
    """`L2  MAIN  12 box  expires 2026-05-01  (3 allocated)`."""
    expiry = f"expires {b.expires}" if b.expires is not None else "no expiry"
    line = f"{b.lot}  {b.location}  {b.qty} {unit}  {expiry}"
    if b.allocated > 0:
        line += f"  ({b.allocated} allocated)"
    return line


def format_lot_split(parts: list[LotQty]) -> str:
    """`L1 3, L2 2`."""
    return ", ".join(f"{p.lot} {abs(p.qty)}" for p in parts)


def format_transfer(t: Transfer, unit: str) -> str:
    return f"transfer {t.id}: {t.qty} {unit} of {t.sku} from {t.source} to {t.dest} ({format_lot_split(t.lots)})"


def format_po(po: PurchaseOrder) -> str:
    """The order and one indented line per order line."""
    rows = [f"{po.id}  {po.supplier}  {po.status}  created {po.created}"]
    rows += [f"  {ln.sku}  received {ln.received} of {ln.ordered}" for ln in po.lines]
    return "\n".join(rows)


def format_so(so: SalesOrder, allocated: dict[str, int]) -> str:
    """The order and one indented line per order line."""
    rows = [f"{so.id}  {so.customer}  {so.status}  from {so.location}  created {so.created}"]
    rows += [f"  {ln.sku}  shipped {ln.shipped} of {ln.qty}, allocated {allocated.get(ln.sku, 0)}" for ln in so.lines]
    return "\n".join(rows)


def format_count(c: Count) -> str:
    variance = signed(c.variance) if c.variance else "0"
    return f"count {c.id}: {c.sku} at {c.location} expected {c.expected}, counted {c.counted}, variance {variance}"


def format_stock_row(r: StockRow) -> str:
    return (
        f"{r.sku}  on hand {r.on_hand}  allocated {r.allocated}  available {r.available}"
        f"  expired {r.expired}  on order {r.on_order}"
    )


def format_expiring(b: LotBalance, unit: str) -> str:
    return f"{b.lot}  {b.sku}  {b.location}  {b.qty} {unit}  expires {b.expires}"


def format_reorder(r: ReorderRow) -> str:
    return f"{r.sku}  available {r.available}  on order {r.on_order}  reorder at {r.reorder_point}  order {r.suggested}"


def lines(rows: list[str], empty: str) -> str:
    """The rows one per line, or a single placeholder when there are none."""
    return "\n".join(rows) if rows else empty

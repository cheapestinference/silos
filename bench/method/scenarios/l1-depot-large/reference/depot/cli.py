"""cli.py — `python3 -m depot`: argument parsing and the commands.

Every command loads the store, applies one change through the Depot and
saves it back (read-only commands do not save).

    python3 -m depot --store <file> <command> [args] [--today D | --as-of D]

The depot never reads the clock: a command that records something takes
`--today D`, and leaving it out is a usage error.
"""
from __future__ import annotations

import sys
from dataclasses import dataclass, field
from typing import Callable

from depot.dates import check_date
from depot.errors import DepotError
from depot.format import (
    format_count,
    format_expiring,
    format_item,
    format_journal,
    format_lot,
    format_low,
    format_movement,
    format_po,
    format_reorder,
    format_so,
    format_stock_row,
    format_transfer,
    lines,
    plural,
)
from depot.models import MAIN
from depot.service import Depot
from depot.store import load_store, save_store

USAGE = """usage: python3 -m depot --store <file> <command> [args]

items:
  add-item <sku> <name...> [--unit U] [--reorder N]
  set-reorder <sku> <n>
  rename <sku> <name...>
  items
  search <text>

stock:
  add-location <code> <name...>
  locations
  receive <sku> <qty> --today D [--location L] [--expires D] [--note T]
  issue <sku> <qty> --today D [--location L] [--note T]
  adjust <sku> <delta> --reason T --today D [--location L]
  transfer <sku> <qty> <from> <to> --today D [--note T]
  count <sku> <location> <counted> --today D [--note T]
  stock <sku> [--as-of D] [--location L]
  lots <sku> [--location L]
  history <sku>
  journal [--since D] [--until D]
  low-stock

purchase orders:
  po-create <supplier> <sku>:<qty>... --today D
  po-receive <po> <sku> <qty> --today D [--location L] [--expires D]
  po-close <po>
  po-cancel <po>
  po <po>
  pos [--status S]

sales orders:
  so-create <customer> <sku>:<qty>... --today D [--location L]
  so-allocate <so> --today D
  so-ship <so> --today D
  so-cancel <so>
  so <so>
  sos [--status S]

reports:
  report stock --today D [--location L]
  report expiring --today D [--days N]
  report reorder --today D"""

EXIT_REFUSED = 2
EXIT_USAGE = 64
EXPIRING_DAYS = 30


class UsageError(Exception):
    """The command line itself is wrong: exit 64 with the usage text."""


@dataclass
class Parsed:
    store: str
    command: str
    args: list[str] = field(default_factory=list)
    flags: dict[str, str] = field(default_factory=dict)


def parse_args(argv: list[str]) -> Parsed:
    """`--name value` flags anywhere; everything else is positional.

    A lone `-2` is a positional (a negative number), not a flag.
    """
    flags: dict[str, str] = {}
    rest: list[str] = []
    i = 0
    while i < len(argv):
        a = argv[i]
        if a.startswith("--"):
            if i + 1 >= len(argv) or argv[i + 1].startswith("--"):
                raise UsageError(f"{a} needs a value")
            flags[a[2:]] = argv[i + 1]
            i += 2
        else:
            rest.append(a)
            i += 1
    store = flags.pop("store", None)
    if not store:
        raise UsageError("--store <file> is required")
    if not rest:
        raise UsageError("no command")
    return Parsed(store=store, command=rest[0], args=rest[1:], flags=flags)


def need(args: list[str], n: int, shape: str) -> None:
    if len(args) < n:
        raise UsageError(f"usage: {shape}")


def whole(text: str, what: str) -> int:
    """A whole number from the command line; INVALID_ARGUMENT otherwise."""
    try:
        return int(text)
    except ValueError:
        raise DepotError("INVALID_ARGUMENT", f"{what} must be a whole number, got {text!r}") from None


def today_flag(flags: dict[str, str]) -> str:
    if "today" not in flags:
        raise UsageError("--today D is required")
    return check_date(flags["today"], "today")


def optional_date(flags: dict[str, str], name: str) -> str | None:
    return check_date(flags[name], name) if name in flags else None


def order_lines(args: list[str]) -> list[tuple[str, int]]:
    """`SKU:QTY` arguments as (sku, qty) pairs."""
    out: list[tuple[str, int]] = []
    for a in args:
        sku, sep, qty = a.rpartition(":")
        if not sep or not sku:
            raise DepotError("INVALID_ARGUMENT", f"an order line is <sku>:<qty>, got {a!r}")
        out.append((sku, whole(qty, f"the qty of {sku}")))
    return out


@dataclass
class Ctx:
    depot: Depot
    args: list[str]
    flags: dict[str, str]
    #: set by a read-only command so the store is not rewritten
    changed: bool = True

    def unit(self, sku: str) -> str:
        return self.depot.item(sku).unit

    def location(self) -> str:
        return self.flags.get("location", MAIN)


# ── items ────────────────────────────────────────────────────────────────────
def cmd_add_item(c: Ctx) -> str:
    need(c.args, 2, "add-item <sku> <name...>")
    reorder = whole(c.flags["reorder"], "reorder point") if "reorder" in c.flags else 0
    item = c.depot.add_item(c.args[0], " ".join(c.args[1:]), c.flags.get("unit", "each"), reorder)
    return f"added {format_item(item, 0)}"


def cmd_set_reorder(c: Ctx) -> str:
    need(c.args, 2, "set-reorder <sku> <n>")
    item = c.depot.set_reorder_point(c.args[0], whole(c.args[1], "reorder point"))
    return format_item(item, c.depot.on_hand(item.sku))


def cmd_rename(c: Ctx) -> str:
    need(c.args, 2, "rename <sku> <name...>")
    item = c.depot.rename_item(c.args[0], " ".join(c.args[1:]))
    return format_item(item, c.depot.on_hand(item.sku))


def cmd_items(c: Ctx) -> str:
    c.changed = False
    return lines([format_item(i, c.depot.on_hand(i.sku)) for i in c.depot.items()], "no items")


def cmd_search(c: Ctx) -> str:
    need(c.args, 1, "search <text>")
    c.changed = False
    found = c.depot.search(" ".join(c.args))
    return lines([format_item(i, c.depot.on_hand(i.sku)) for i in found], "nothing found")


# ── stock ────────────────────────────────────────────────────────────────────
def cmd_add_location(c: Ctx) -> str:
    need(c.args, 2, "add-location <code> <name...>")
    loc = c.depot.add_location(c.args[0], " ".join(c.args[1:]))
    return f"added location {loc.code}  {loc.name}"


def cmd_locations(c: Ctx) -> str:
    c.changed = False
    return lines([f"{loc.code}  {loc.name}" for loc in c.depot.locations()], "no locations")


def cmd_receive(c: Ctx) -> str:
    need(c.args, 2, "receive <sku> <qty>")
    today = today_flag(c.flags)
    m = c.depot.receive(
        c.args[0], whole(c.args[1], "qty"), today, c.flags.get("note", ""),
        location=c.location(), expires=optional_date(c.flags, "expires"),
    )
    return f"received {m.qty} {c.unit(m.sku)} of {m.sku} (on hand {c.depot.on_hand(m.sku)})"


def cmd_issue(c: Ctx) -> str:
    need(c.args, 2, "issue <sku> <qty>")
    today = today_flag(c.flags)
    m = c.depot.issue(c.args[0], whole(c.args[1], "qty"), today, c.flags.get("note", ""), location=c.location())
    return f"issued {-m.qty} {c.unit(m.sku)} of {m.sku} (on hand {c.depot.on_hand(m.sku)})"


def cmd_adjust(c: Ctx) -> str:
    need(c.args, 2, "adjust <sku> <delta> --reason T")
    if "reason" not in c.flags:
        raise UsageError("--reason T is required")
    today = today_flag(c.flags)
    m = c.depot.adjust(c.args[0], whole(c.args[1], "delta"), today, c.flags["reason"], location=c.location())
    return f"adjusted {m.sku} by {m.qty:+d} (on hand {c.depot.on_hand(m.sku)})"


def cmd_transfer(c: Ctx) -> str:
    need(c.args, 4, "transfer <sku> <qty> <from> <to>")
    today = today_flag(c.flags)
    t = c.depot.transfer(c.args[0], whole(c.args[1], "qty"), c.args[2], c.args[3], today, c.flags.get("note", ""))
    return format_transfer(t, c.unit(t.sku))


def cmd_count(c: Ctx) -> str:
    need(c.args, 3, "count <sku> <location> <counted>")
    today = today_flag(c.flags)
    result = c.depot.count(c.args[0], c.args[1], whole(c.args[2], "counted"), today, c.flags.get("note", ""))
    return format_count(result)


def cmd_stock(c: Ctx) -> str:
    need(c.args, 1, "stock <sku>")
    c.changed = False
    item = c.depot.item(c.args[0])
    as_of = optional_date(c.flags, "as-of")
    if "location" in c.flags:
        loc = c.flags["location"]
        return f"{item.sku}  {c.depot.on_hand(item.sku, as_of, location=loc)} {item.unit} on hand at {loc}"
    return f"{item.sku}  {c.depot.on_hand(item.sku, as_of)} {item.unit} on hand"


def cmd_lots(c: Ctx) -> str:
    need(c.args, 1, "lots <sku>")
    c.changed = False
    item = c.depot.item(c.args[0])
    rows = c.depot.lots(item.sku, c.flags.get("location"))
    return lines([format_lot(b, item.unit) for b in rows], "no stock")


def cmd_history(c: Ctx) -> str:
    need(c.args, 1, "history <sku>")
    c.changed = False
    return lines([format_movement(m) for m in c.depot.history(c.args[0])], "no movements")


def cmd_journal(c: Ctx) -> str:
    c.changed = False
    since, until = optional_date(c.flags, "since"), optional_date(c.flags, "until")
    return lines([format_journal(m) for m in c.depot.journal(since, until)], "no movements")


def cmd_low_stock(c: Ctx) -> str:
    c.changed = False
    return lines([format_low(i, n) for i, n in c.depot.low_stock()], "nothing low")


# ── purchase orders ──────────────────────────────────────────────────────────
def cmd_po_create(c: Ctx) -> str:
    need(c.args, 2, "po-create <supplier> <sku>:<qty>...")
    today = today_flag(c.flags)
    po = c.depot.create_po(c.args[0], order_lines(c.args[1:]), today)
    return f"created {po.id} for {po.supplier}: {plural(len(po.lines), 'line')}"


def cmd_po_receive(c: Ctx) -> str:
    need(c.args, 3, "po-receive <po> <sku> <qty>")
    today = today_flag(c.flags)
    po_id, sku = c.args[0], c.args[1]
    m = c.depot.receive_po(
        po_id, sku, whole(c.args[2], "qty"), today,
        location=c.location(), expires=optional_date(c.flags, "expires"), note=c.flags.get("note", ""),
    )
    po = c.depot.purchase_order(po_id)
    return (
        f"received {m.qty} {c.unit(sku)} of {sku} on {po.id} into lot {m.lots[0].lot} at {m.location}"
        f" ({po.id} {po.status})"
    )


def cmd_po_close(c: Ctx) -> str:
    need(c.args, 1, "po-close <po>")
    return f"{c.depot.close_po(c.args[0]).id} closed"


def cmd_po_cancel(c: Ctx) -> str:
    need(c.args, 1, "po-cancel <po>")
    return f"{c.depot.cancel_po(c.args[0]).id} cancelled"


def cmd_po(c: Ctx) -> str:
    need(c.args, 1, "po <po>")
    c.changed = False
    return format_po(c.depot.purchase_order(c.args[0]))


def cmd_pos(c: Ctx) -> str:
    c.changed = False
    rows = [f"{po.id}  {po.supplier}  {po.status}" for po in c.depot.purchase_orders(c.flags.get("status"))]
    return lines(rows, "no purchase orders")


# ── sales orders ─────────────────────────────────────────────────────────────
def allocated_by_sku(depot: Depot, so_id: str) -> dict[str, int]:
    out: dict[str, int] = {}
    for a in depot.allocations(so_id):
        out[a.sku] = out.get(a.sku, 0) + a.qty
    return out


def cmd_so_create(c: Ctx) -> str:
    need(c.args, 2, "so-create <customer> <sku>:<qty>...")
    today = today_flag(c.flags)
    so = c.depot.create_so(c.args[0], order_lines(c.args[1:]), today, location=c.location())
    return f"created {so.id} for {so.customer}: {plural(len(so.lines), 'line')}"


def cmd_so_allocate(c: Ctx) -> str:
    need(c.args, 1, "so-allocate <so>")
    today = today_flag(c.flags)
    so_id = c.args[0]
    c.depot.allocate(so_id, today)
    so = c.depot.sales_order(so_id)
    held = allocated_by_sku(c.depot, so_id)
    return "\n".join(f"{so.id}  {ln.sku}  allocated {held.get(ln.sku, 0)} of {ln.qty - ln.shipped}" for ln in so.lines)


def cmd_so_ship(c: Ctx) -> str:
    need(c.args, 1, "so-ship <so>")
    today = today_flag(c.flags)
    moved = c.depot.ship(c.args[0], today, c.flags.get("note", ""))
    so = c.depot.sales_order(c.args[0])
    rows = [f"shipped {-m.qty} {c.unit(m.sku)} of {m.sku}" for m in moved]
    return "\n".join(rows + [f"{so.id} {so.status}"])


def cmd_so_cancel(c: Ctx) -> str:
    need(c.args, 1, "so-cancel <so>")
    return f"{c.depot.cancel_so(c.args[0]).id} cancelled"


def cmd_so(c: Ctx) -> str:
    need(c.args, 1, "so <so>")
    c.changed = False
    so = c.depot.sales_order(c.args[0])
    return format_so(so, allocated_by_sku(c.depot, so.id))


def cmd_sos(c: Ctx) -> str:
    c.changed = False
    rows = [f"{so.id}  {so.customer}  {so.status}" for so in c.depot.sales_orders(c.flags.get("status"))]
    return lines(rows, "no sales orders")


# ── reports ──────────────────────────────────────────────────────────────────
def cmd_report(c: Ctx) -> str:
    need(c.args, 1, "report stock|expiring|reorder")
    c.changed = False
    kind = c.args[0]
    if kind not in ("stock", "expiring", "reorder"):
        raise UsageError(f"unknown report {kind!r}")
    today = today_flag(c.flags)
    if kind == "stock":
        rows = c.depot.stock_report(today, c.flags.get("location"))
        return lines([format_stock_row(r) for r in rows], "no items")
    if kind == "expiring":
        days = whole(c.flags["days"], "days") if "days" in c.flags else EXPIRING_DAYS
        found = c.depot.expiring(today, days, c.flags.get("location"))
        return lines([format_expiring(b, c.unit(b.sku)) for b in found], "nothing expiring")
    return lines([format_reorder(r) for r in c.depot.reorder_report(today)], "nothing to reorder")


COMMANDS: dict[str, Callable[[Ctx], str]] = {
    "add-item": cmd_add_item,
    "set-reorder": cmd_set_reorder,
    "rename": cmd_rename,
    "items": cmd_items,
    "search": cmd_search,
    "add-location": cmd_add_location,
    "locations": cmd_locations,
    "receive": cmd_receive,
    "issue": cmd_issue,
    "adjust": cmd_adjust,
    "transfer": cmd_transfer,
    "count": cmd_count,
    "stock": cmd_stock,
    "lots": cmd_lots,
    "history": cmd_history,
    "journal": cmd_journal,
    "low-stock": cmd_low_stock,
    "po-create": cmd_po_create,
    "po-receive": cmd_po_receive,
    "po-close": cmd_po_close,
    "po-cancel": cmd_po_cancel,
    "po": cmd_po,
    "pos": cmd_pos,
    "so-create": cmd_so_create,
    "so-allocate": cmd_so_allocate,
    "so-ship": cmd_so_ship,
    "so-cancel": cmd_so_cancel,
    "so": cmd_so,
    "sos": cmd_sos,
    "report": cmd_report,
}


def run_command(p: Parsed) -> str:
    """Runs one command; returns what to print."""
    handler = COMMANDS.get(p.command)
    if handler is None:
        raise UsageError(f"unknown command {p.command!r}")
    ctx = Ctx(depot=Depot(load_store(p.store)), args=p.args, flags=p.flags)
    out = handler(ctx)
    if ctx.changed:
        save_store(p.store, ctx.depot.data)
    return out


def main(argv: list[str]) -> int:
    try:
        out = run_command(parse_args(argv))
    except UsageError as e:
        print(f"error: {e}\n{USAGE}", file=sys.stderr)
        return EXIT_USAGE
    except DepotError as e:
        print(f"error: {e.code}: {e.message}", file=sys.stderr)
        return EXIT_REFUSED
    print(out)
    return 0

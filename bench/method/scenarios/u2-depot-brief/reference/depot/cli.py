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

from depot.dates import check_date
from depot.errors import DepotError
from depot.format import format_cover, format_item, format_journal, format_low, format_movement, lines
from depot.service import Depot
from depot.store import load_store, save_store

USAGE = """usage: python3 -m depot --store <file> <command> [args]

commands:
  add-item <sku> <name...> [--unit U] [--reorder N]
  set-reorder <sku> <n>
  rename <sku> <name...>
  items
  search <text>
  receive <sku> <qty> --today D [--note T]
  issue <sku> <qty> --today D [--note T]
  adjust <sku> <delta> --reason T --today D
  stock <sku> [--as-of D]
  history <sku>
  journal [--since D] [--until D]
  low-stock
  cover <sku> --as-of D
  short-cover --as-of D"""

EXIT_REFUSED = 2
EXIT_USAGE = 64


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


def as_of_flag(flags: dict[str, str]) -> str:
    if "as-of" not in flags:
        raise UsageError("--as-of D is required")
    return check_date(flags["as-of"], "as-of")


def run_command(p: Parsed) -> str:
    """Runs one command; returns what to print."""
    depot = Depot(load_store(p.store))
    args, flags = p.args, p.flags
    changed = True
    cmd = p.command
    if cmd == "add-item":
        need(args, 2, "add-item <sku> <name...>")
        reorder = whole(flags["reorder"], "reorder point") if "reorder" in flags else 0
        item = depot.add_item(args[0], " ".join(args[1:]), flags.get("unit", "each"), reorder)
        out = f"added {format_item(item, 0)}"
    elif cmd == "set-reorder":
        need(args, 2, "set-reorder <sku> <n>")
        item = depot.set_reorder_point(args[0], whole(args[1], "reorder point"))
        out = format_item(item, depot.on_hand(item.sku))
    elif cmd == "rename":
        need(args, 2, "rename <sku> <name...>")
        item = depot.rename_item(args[0], " ".join(args[1:]))
        out = format_item(item, depot.on_hand(item.sku))
    elif cmd == "search":
        need(args, 1, "search <text>")
        changed = False
        found = depot.search(" ".join(args))
        out = lines([format_item(i, depot.on_hand(i.sku)) for i in found], "nothing found")
    elif cmd == "items":
        changed = False
        out = lines([format_item(i, depot.on_hand(i.sku)) for i in depot.items()], "no items")
    elif cmd == "receive":
        need(args, 2, "receive <sku> <qty>")
        today = today_flag(flags)
        m = depot.receive(args[0], whole(args[1], "qty"), today, flags.get("note", ""))
        item = depot.item(m.sku)
        out = f"received {m.qty} {item.unit} of {m.sku} (on hand {depot.on_hand(m.sku)})"
    elif cmd == "issue":
        need(args, 2, "issue <sku> <qty>")
        today = today_flag(flags)
        m = depot.issue(args[0], whole(args[1], "qty"), today, flags.get("note", ""))
        item = depot.item(m.sku)
        out = f"issued {-m.qty} {item.unit} of {m.sku} (on hand {depot.on_hand(m.sku)})"
    elif cmd == "adjust":
        need(args, 2, "adjust <sku> <delta> --reason T")
        if "reason" not in flags:
            raise UsageError("--reason T is required")
        today = today_flag(flags)
        m = depot.adjust(args[0], whole(args[1], "delta"), today, flags["reason"])
        out = f"adjusted {m.sku} by {m.qty:+d} (on hand {depot.on_hand(m.sku)})"
    elif cmd == "stock":
        need(args, 1, "stock <sku>")
        changed = False
        item = depot.item(args[0])
        as_of = check_date(flags["as-of"], "as-of") if "as-of" in flags else None
        out = f"{item.sku}  {depot.on_hand(item.sku, as_of)} {item.unit} on hand"
    elif cmd == "history":
        need(args, 1, "history <sku>")
        changed = False
        out = lines([format_movement(m) for m in depot.history(args[0])], "no movements")
    elif cmd == "journal":
        changed = False
        since = check_date(flags["since"], "since") if "since" in flags else None
        until = check_date(flags["until"], "until") if "until" in flags else None
        out = lines([format_journal(m) for m in depot.journal(since, until)], "no movements")
    elif cmd == "low-stock":
        changed = False
        out = lines([format_low(i, n) for i, n in depot.low_stock()], "nothing low")
    elif cmd == "cover":
        need(args, 1, "cover <sku> --as-of D")
        changed = False
        as_of = as_of_flag(flags)
        item = depot.item(args[0])
        out = format_cover(item, depot.days_of_cover(item.sku, as_of))
    elif cmd == "short-cover":
        changed = False
        out = lines([format_cover(i, n) for i, n in depot.short_cover(as_of_flag(flags))], "nothing short")
    else:
        raise UsageError(f"unknown command {cmd!r}")
    if changed:
        save_store(p.store, depot.data)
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

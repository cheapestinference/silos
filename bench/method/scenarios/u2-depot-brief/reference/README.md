# depot

A small warehouse inventory tool. Items, and the stock movements that change
how many of each are on hand, live in one JSON store file; the CLI edits it.

Python 3.12, standard library only: no install step, no dependencies.

```bash
python3 -m unittest discover -s tests -t . -v     # the tests
python3 -m depot --store depot.json add-item BOLT-M6 Hex bolt M6 --unit box --reorder 20
python3 -m depot --store depot.json receive BOLT-M6 50 --today 2026-03-01 --note "first delivery"
python3 -m depot --store depot.json issue BOLT-M6 35 --today 2026-03-04
python3 -m depot --store depot.json adjust BOLT-M6 -2 --reason "damaged" --today 2026-03-05
python3 -m depot --store depot.json stock BOLT-M6 --as-of 2026-03-04
python3 -m depot --store depot.json history BOLT-M6
python3 -m depot --store depot.json journal --since 2026-03-01 --until 2026-03-31
python3 -m depot --store depot.json search bolt
python3 -m depot --store depot.json low-stock
python3 -m depot --store depot.json cover BOLT-M6 --as-of 2026-03-31
python3 -m depot --store depot.json short-cover --as-of 2026-03-31
```

## Rules

- An item has a sku (2–20 capitals, digits or dashes), a name, a unit (a
  lowercase word, `each` by default) and a reorder point (0 = none).
- Stock changes only through movements: a receipt adds, an issue takes, an
  adjustment does either and needs a reason. The quantity on hand is the
  sum of an item's movements; it never goes below zero.
- Movements of an item are recorded in date order: a movement dated before
  the item's latest one is refused with `INVALID_DATE`.
- Dates are calendar days, `YYYY-MM-DD`. The depot never reads the clock:
  every command that records something takes `--today`, and leaving it out
  is a usage error. `stock` takes `--as-of` to see the stock on a past day.
- An item is low on stock when it has a reorder point and at most that many
  units on hand.

- Days of cover: how many whole days (rounded down) the stock on hand at the
  end of the as-of day lasts at the item's average daily usage over the last
  30 days, the as-of day included. Usage is issues plus stock lost to
  negative adjustments; receipts and positive adjustments do not offset it.
  With no usage in those 30 days there is no figure (`no recent usage`).
- `short-cover` lists the items with at most 14 days of cover, by sku.

## Layout

| File               | What it holds                                 |
| ------------------ | --------------------------------------------- |
| `depot/models.py`  | the data model                                |
| `depot/errors.py`  | `DepotError` and its codes                    |
| `depot/dates.py`   | calendar-day arithmetic                       |
| `depot/store.py`   | loading, validating and saving the store file |
| `depot/service.py` | the `Depot` class: every rule                 |
| `depot/format.py`  | text output of the CLI                        |
| `depot/cli.py`     | argument parsing and commands                 |

## Errors

Every refusal is a `DepotError` with a `code`. The CLI prints
`error: <CODE>: <message>` on stderr and exits with status 2; a usage error
exits with status 64.

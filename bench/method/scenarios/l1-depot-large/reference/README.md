# depot

A small warehouse inventory tool. Items, the locations they sit in, the lots
they arrived in, purchase orders, sales orders and cycle counts live in one
JSON store file; the CLI edits it.

Python 3.12, standard library only: no install step, no dependencies.

```bash
python3 -m unittest discover -s tests -t . -v     # the tests
python3 -m depot --store depot.json add-item BOLT-M6 Hex bolt M6 --unit box --reorder 20
python3 -m depot --store depot.json add-location VAN Delivery van
python3 -m depot --store depot.json receive BOLT-M6 50 --today 2026-03-01 --note "first delivery"
python3 -m depot --store depot.json receive MILK-1 24 --today 2026-03-01 --expires 2026-03-12
python3 -m depot --store depot.json transfer BOLT-M6 10 MAIN VAN --today 2026-03-02
python3 -m depot --store depot.json po-create Acme BOLT-M6:100 --today 2026-03-02
python3 -m depot --store depot.json po-receive PO1 BOLT-M6 40 --today 2026-03-05
python3 -m depot --store depot.json so-create "Corner Cafe" MILK-1:6 --today 2026-03-05
python3 -m depot --store depot.json so-allocate SO1 --today 2026-03-05
python3 -m depot --store depot.json so-ship SO1 --today 2026-03-06
python3 -m depot --store depot.json count BOLT-M6 VAN 9 --today 2026-03-07
python3 -m depot --store depot.json report stock --today 2026-03-07
python3 -m depot --store depot.json report expiring --today 2026-03-07 --days 7
python3 -m depot --store depot.json report reorder --today 2026-03-07
```

## Rules

### Items and movements

- An item has a sku (2–20 capitals, digits or dashes), a name, a unit (a
  lowercase word, `each` by default) and a reorder point (0 = none).
- Stock changes only through movements: receipts, issues, adjustments
  (with a reason), transfers, shipments and counts. The quantity on hand is
  the sum of an item's movements; no lot ever goes below zero anywhere.
- Movements of an item are recorded in date order: a movement dated before
  the item's latest one is refused with `INVALID_DATE`.
- Dates are calendar days, `YYYY-MM-DD`. The depot never reads the clock:
  every command that records something takes `--today`, and leaving it out
  is a usage error.

### Locations and lots

- Every store has the location `MAIN`; `add-location` adds more (codes of
  1–12 capitals, digits or dashes, starting with a capital).
- Every arrival of stock — a receipt, a purchase-order receipt, a positive
  adjustment or count — is a new lot (`L1`, `L2`, …) at the location it
  arrives at. Receipts may carry an expiry; a lot is usable through its
  expiry day and expired from the day after.
- **Pick order**: earliest expiry first, lots without expiry last, then by
  lot number. Issues, transfers and allocations take free stock of
  unexpired lots in pick order; a negative adjustment takes free stock in
  pick order with expired lots included (they sort first).
- **Free** stock is what sales-order allocations do not hold. **Available**
  stock is free stock in unexpired lots.

### Transfers

- `transfer` moves free, unexpired stock between two locations; the lots
  keep their id and expiry. It records a `transfer-out` and a `transfer-in`
  movement, both naming the transfer (`T1`, …).

### Purchase orders

- `open` → `partial` after the first receipt → `received` when every line
  is complete. A partial order can be closed (`closed`); an open one can be
  cancelled (`cancelled`). Receiving more than a line still expects is
  `OVER_RECEIPT`; receiving on a finished order is `PO_STATE`.
- **On order** is what open and partial orders still expect.

### Sales orders

- An order ships from one location. `so-allocate` reserves what each line
  still needs from available stock in pick order; short stock allocates
  what there is. `so-ship` ships everything allocated; the order is
  `shipped` when every line is complete, `partial` otherwise. Allocations on
  lots that have expired are released when allocating or shipping.
- An order that is `open` or `partial` can be cancelled; it releases what it
  held.

### Cycle counts

- A count compares what is counted at a location with what the books say
  (every lot, expired and allocated included) and corrects the difference:
  found stock is a new lot with no expiry; missing stock comes off free
  stock first (in pick order), then off allocations — the newest sales
  order's first.

### Reports

- `report stock`: on hand, allocated, available, expired and on order per
  item (`available = on hand − allocated − expired`).
- `report expiring`: lots expiring between today and today + N days
  (default 30), both included.
- `report reorder`: items whose available stock plus what is on order is at
  or below the reorder point, with a suggested order of twice the reorder
  point minus that position.

### The store file

- Version 2. A version-1 file still loads: everything moves to `MAIN`, and
  each item with stock history gets one lot (numbered in sku order, received
  on its first movement's day, no expiry). The next save writes version 2.

## Commands

| Command                                                              | Prints                                                                                               |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `add-location <code> <name...>`                                      | `added location <code>  <name>`                                                                      |
| `locations`                                                          | `<code>  <name>` per location                                                                        |
| `lots <sku> [--location L]`                                          | `<lot>  <location>  <n> <unit>  expires <D>` (or `no expiry`), `  (<a> allocated)` when some is held |
| `transfer <sku> <qty> <from> <to> --today D`                         | `transfer T1: <n> <unit> of <sku> from <from> to <to> (L1 3, L2 2)`                                  |
| `po-create <supplier> <sku>:<qty>... --today D`                      | `created PO1 for <supplier>: <n> lines`                                                              |
| `po-receive <po> <sku> <qty> --today D [--location L] [--expires D]` | `received <n> <unit> of <sku> on <po> into lot <lot> at <location> (<po> <status>)`                  |
| `po-close <po>`, `po-cancel <po>`                                    | `<po> closed`, `<po> cancelled`                                                                      |
| `po <po>`, `pos [--status S]`                                        | the order and its lines; one line per order                                                          |
| `so-create <customer> <sku>:<qty>... --today D [--location L]`       | `created SO1 for <customer>: <n> lines`                                                              |
| `so-allocate <so> --today D`                                         | `<so>  <sku>  allocated <a> of <open>` per line                                                      |
| `so-ship <so> --today D`                                             | `shipped <n> <unit> of <sku>` per line, then `<so> <status>`                                         |
| `so-cancel <so>`                                                     | `<so> cancelled`                                                                                     |
| `so <so>`, `sos [--status S]`                                        | the order and its lines; one line per order                                                          |
| `count <sku> <location> <counted> --today D`                         | `count C1: <sku> at <location> expected <e>, counted <c>, variance <v>`                              |
| `report stock\|expiring\|reorder --today D`                          | see Reports                                                                                          |

`receive`, `issue` and `adjust` take `--location L` (default `MAIN`),
`receive` takes `--expires D`, and `stock` takes `--location L`.

## Layout

| File                  | What it holds                                                   |
| --------------------- | --------------------------------------------------------------- |
| `depot/models.py`     | the data model                                                  |
| `depot/errors.py`     | `DepotError` and its codes                                      |
| `depot/dates.py`      | calendar-day arithmetic                                         |
| `depot/checks.py`     | argument checks, ids, expiry and pick order                     |
| `depot/store.py`      | loading, validating and saving the store file                   |
| `depot/migrate.py`    | reading a version-1 store as version 2                          |
| `depot/service.py`    | the `Depot` class: items, locations, lots, movements, transfers |
| `depot/purchasing.py` | purchase orders and receipts                                    |
| `depot/sales.py`      | sales orders, allocation and shipping                           |
| `depot/counting.py`   | cycle counts                                                    |
| `depot/reports.py`    | stock, expiry and reorder reports                               |
| `depot/format.py`     | text output of the CLI                                          |
| `depot/cli.py`        | argument parsing and commands                                   |

## Errors

Every refusal is a `DepotError` with a `code`. The CLI prints
`error: <CODE>: <message>` on stderr and exits with status 2; a usage error
exits with status 64. Checks run in a fixed order: malformed dates, unknown
records, argument values, the state of an order, the date order of
movements, then quantities. A refused operation changes nothing.

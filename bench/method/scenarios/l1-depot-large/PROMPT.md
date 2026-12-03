In this repository (`depot`, a small warehouse inventory tool), add **locations, lots with expiry, transfers, purchase orders, sales orders with allocation, cycle counts and reports**, with a new version of the store file. Keep everything that works today working — every existing method keeps its signature (new parameters are keyword arguments with defaults) and every existing command keeps its output — keep version-1 store files loading, and add tests for what you build. The behaviour below is the contract; how you structure the code is up to you. Standard library only.

Names below are exact: classes live in `depot.models`, methods on `depot.service.Depot`, refusals are `DepotError` with the code given. Ids are given in creation order, never reused: lots `L1, L2, …`, transfers `T1, …`, purchase orders `PO1, …`, sales orders `SO1, …`, counts `C1, …` (movements keep `M1, …`).

## Order of checks

Every operation checks, in this order, and refuses with the first failure: (1) malformed dates, `INVALID_DATE`; (2) unknown records named by the arguments, in argument order: `NO_SUCH_ITEM`, `NO_SUCH_LOCATION`, `NO_SUCH_PO`, `NO_SUCH_SO`; (3) argument values: `INVALID_ARGUMENT`, `DUPLICATE`, `SAME_LOCATION`, `NOT_ON_PO`, and `INVALID_DATE` for an expiry before `today`; (4) the state of an order: `PO_STATE`, `SO_STATE`; (5) a `today` earlier than the latest movement of an item it records a movement for, `INVALID_DATE` (the existing rule); (6) quantities: `INSUFFICIENT_STOCK`, `OVER_RECEIPT`, `NOTHING_TO_SHIP`. A refused operation changes nothing.

## Locations

- `Location(code, name)`. `Depot.add_location(code, name)` returns it: the code matches `^[A-Z][A-Z0-9-]{0,11}$` and the name is not blank (`INVALID_ARGUMENT`, name stripped); an existing code is `DUPLICATE`. `Depot.location(code)` returns it or refuses `NO_SUCH_LOCATION`; `Depot.locations()` lists them by code.
- Every store has the location `MAIN` named `Main`: a new store and a migrated one.
- `receive`, `issue` and `adjust` take a keyword `location="MAIN"`. `on_hand(sku, as_of=None, location=None)` counts one location, or all of them with `None`.

## Lots

- `Lot(id, sku, received, expires)`; `expires` is a date or `None`. Every addition of stock creates a new lot at the location it arrives at, received on `today`: `receive` (keyword `expires=None`), a purchase-order receipt, a positive `adjust`, a positive count variance. Only `receive` and purchase-order receipts can set an expiry; it may not be before `today`.
- A lot is **expired** on day D when it has an expiry and `expires < D` (it is usable through its expiry day).
- **Pick order**: lots by expiry, earliest first, lots without expiry last; ties by lot number.
- A movement keeps its `qty` and records which lots it touched: `Movement(id, sku, kind, qty, on, note, location, lots, ref)`, `lots` a list of `LotQty(lot, qty)` with the sign of the movement and summing to `qty`; `ref` is the transfer, order or count id that caused it, `""` otherwise. Kinds: `receive`, `issue`, `adjust`, `transfer-out`, `transfer-in`, `ship`, `count`. One operation still records one movement per location it changes.
- The quantity of a lot at a location is the sum of its movements there. **Allocated** quantity is what sales-order allocations hold on that lot at that location; **free** = quantity − allocated.
- `Depot.lots(sku, location=None)` returns `LotBalance(lot, sku, location, expires, qty, allocated)` for every lot and location holding stock (qty > 0), in pick order, ties by location code.
- `Depot.available(sku, today, location=None)` = free quantity in lots not expired on `today`.
- `issue` takes free stock of lots not expired on `today`, at its location, in pick order; not enough is `INSUFFICIENT_STOCK`. A negative `adjust` takes free stock in pick order including expired lots (they sort first); not enough is `INSUFFICIENT_STOCK`.

## Transfers

- `Depot.transfer(sku, qty, source, dest, today, note="")` returns `Transfer(id, sku, qty, source, dest, on, lots)` (`lots` as `LotQty` with positive quantities). It moves free stock of lots not expired on `today` from `source` to `dest` in pick order; lots keep their id and expiry. It records a `transfer-out` movement at the source, then a `transfer-in` at the destination, both with `ref` = the transfer id. `source == dest` is `SAME_LOCATION`; not enough is `INSUFFICIENT_STOCK`.

## Purchase orders

- `Depot.create_po(supplier, lines, today)` with `lines` a list of `(sku, qty)` returns `PurchaseOrder(id, supplier, created, status, lines)`, lines `POLine(sku, ordered, received)` in the given order, status `"open"`. Refusals: an unknown sku `NO_SUCH_ITEM`; a blank supplier, no lines, or a qty that is not a whole number ≥ 1 `INVALID_ARGUMENT`; a sku twice `DUPLICATE`.
- `Depot.receive_po(po_id, sku, qty, today, location="MAIN", expires=None, note="")` records a `receive` movement with `ref` = the PO id into a new lot, adds to the line's `received` and returns the movement. A sku that is not a line of the PO is `NOT_ON_PO`; a PO that is `received`, `closed` or `cancelled` is `PO_STATE`; more than the line still expects is `OVER_RECEIPT`.
- Status: `"partial"` after the first receipt, `"received"` once every line is fully received. `Depot.close_po(po_id)` closes a `partial` PO for good (`"closed"`); `Depot.cancel_po(po_id)` cancels an `open` one (`"cancelled"`); any other status is `PO_STATE`.
- `Depot.purchase_order(po_id)`, `Depot.purchase_orders(status=None)` by number. `Depot.on_order(sku)` = ordered − received over `open` and `partial` POs.

## Sales orders and allocation

- `Depot.create_so(customer, lines, today, location="MAIN")` returns `SalesOrder(id, customer, created, location, status, lines)`, lines `SOLine(sku, qty, shipped)`, status `"open"`; refusals as for `create_po` (blank customer `INVALID_ARGUMENT`), plus `NO_SUCH_LOCATION`.
- `Depot.allocate(so_id, today)` reserves, for each line in order, what it still needs (qty − shipped − already allocated) from free stock of lots not expired on `today` at the order's location, in pick order. Short stock allocates what there is — never an error. It returns the `Allocation(so, sku, lot, location, qty)` pieces made by this call, in the order made; in the store, allocations of the same order, sku, lot and location are merged into one record. `Depot.allocations(so_id=None)` lists the records in the order they were first made.
- At the start of `allocate` and `ship`, the order's allocations on lots expired on `today` are released.
- `Depot.ship(so_id, today, note="")` ships everything allocated to the order: one `ship` movement per line with allocations, in line order, at the order's location, `ref` = the SO id; the line's `shipped` grows, its allocations are removed. It returns the movements. Nothing allocated is `NOTHING_TO_SHIP`. Status afterwards: `"shipped"` when every line is fully shipped, otherwise `"partial"`.
- `Depot.cancel_so(so_id)` cancels an `open` or `partial` order and releases its allocations. `allocate`, `ship` and `cancel_so` on a `shipped` or `cancelled` order are `SO_STATE`.
- `Depot.sales_order(so_id)`, `Depot.sales_orders(status=None)` by number.

## Cycle counts

- `Depot.count(sku, location, counted, today, note="")` returns `Count(id, sku, location, on, expected, counted)` with a `variance` property (counted − expected); `expected` is the quantity on hand at that location (every lot, expired or allocated too). `counted` must be a whole number ≥ 0. A variance other than 0 records one `count` movement with `ref` = the count id: a positive one into a new lot with no expiry; a negative one takes free stock in pick order including expired lots, then allocated stock — lots in pick order and, within a lot, the allocations of the newest sales order first — reducing those allocations (a record reduced to 0 disappears).
- `Depot.counts(sku=None)` lists counts by number.

## Reports

- `Depot.stock_report(today, location=None)` returns a `StockRow(sku, on_hand, allocated, available, expired, on_order)` for every item, by sku: `expired` is the quantity in lots expired on `today`, `allocated` the allocations on lots not expired, `available` = on_hand − allocated − expired, `on_order` over every location.
- `Depot.expiring(today, days=30, location=None)` returns the `LotBalance`s whose expiry falls between `today` and `today + days`, both included, by expiry, lot number, then location. `days` must be a whole number ≥ 0.
- `Depot.reorder_report(today)` returns `ReorderRow(sku, available, on_order, reorder_point, suggested)`, by sku, for every item with a reorder point > 0 whose `available(today) + on_order` is at or below it; `suggested` = 2 × reorder point − (available + on order).

## Store version 2

- The file becomes `"version": 2` with these top-level keys: `version, items, locations, lots, movements, purchase_orders, sales_orders, allocations, counts, next_movement, next_lot, next_transfer, next_po, next_so, next_count` (records written with the field names above). Validate the new parts like the old ones: well-formed records, unique ids, known references (sku, location, lot, order), statuses, counters ≥ 1, and no lot below zero at any location. Anything else is `INVALID_STORE`.
- A version-1 file still loads, as version 2: `MAIN` is added; every item with movements gets one lot, numbered in sku order, `received` = the day of its first movement, no expiry; every old movement is at `MAIN` with its whole qty in its item's lot, `ref` `""`. It is written back as version 2 on the next save.

## CLI

Every command that records something takes `--today D`, as today. Quantities print as `<n> <unit>`.

- `add-location <code> <name...>` prints `added location <code>  <name>`; `locations` prints `<code>  <name>` per location.
- `receive`, `issue`, `adjust` take `--location L`; `receive` takes `--expires D`. Their output does not change (on hand over every location). `stock <sku>` takes `--location L` and then prints `<sku>  <n> <unit> on hand at <L>`.
- `lots <sku> [--location L]`: per lot and location `<lot>  <location>  <n> <unit>  expires <D>` (or `no expiry`), followed by `  (<a> allocated)` when a > 0; `no stock` when none.
- `transfer <sku> <qty> <from> <to> --today D [--note T]` prints `transfer T1: <n> <unit> of <sku> from <from> to <to> (L1 3, L2 2)`.
- `po-create <supplier> <sku>:<qty>... --today D` prints `created PO1 for <supplier>: <n> lines` (`1 line`); an argument not shaped `sku:qty` is `INVALID_ARGUMENT`.
- `po-receive <po> <sku> <qty> --today D [--location L] [--expires D]` prints `received <n> <unit> of <sku> on <po> into lot <lot> at <location> (<po> <status>)`.
- `po-close <po>` prints `<po> closed`; `po-cancel <po>` prints `<po> cancelled`.
- `po <po>` prints `<po>  <supplier>  <status>  created <D>` then one line per order line `  <sku>  received <r> of <ordered>`; `pos [--status S]` prints `<po>  <supplier>  <status>` per order, or `no purchase orders`.
- `so-create <customer> <sku>:<qty>... --today D [--location L]` prints `created SO1 for <customer>: <n> lines`.
- `so-allocate <so> --today D` prints per line `<so>  <sku>  allocated <a> of <open>` (a = allocated to that line now, open = qty − shipped).
- `so-ship <so> --today D` prints `shipped <n> <unit> of <sku>` per movement, then `<so> <status>`.
- `so-cancel <so>` prints `<so> cancelled`.
- `so <so>` prints `<so>  <customer>  <status>  from <location>  created <D>` then `  <sku>  shipped <s> of <qty>, allocated <a>` per line; `sos [--status S]` prints `<so>  <customer>  <status>` per order, or `no sales orders`.
- `count <sku> <location> <counted> --today D [--note T]` prints `count C1: <sku> at <location> expected <e>, counted <c>, variance <v>` (v signed: `+2`, `-2`, `0`).
- `report stock --today D [--location L]` prints per item `<sku>  on hand <n>  allocated <n>  available <n>  expired <n>  on order <n>`, or `no items`. `report expiring --today D [--days N]` (default 30) prints `<lot>  <sku>  <location>  <n> <unit>  expires <D>`, or `nothing expiring`. `report reorder --today D` prints `<sku>  available <a>  on order <o>  reorder at <r>  order <s>`, or `nothing to reorder`. A missing or unknown report is a usage error.

Update the README for the new rules and commands. When you are finished, say so.

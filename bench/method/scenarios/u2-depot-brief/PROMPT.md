In this repository (`depot`, a warehouse inventory tool), I want to see how long the stock of each item will last. Add **days of cover**:

- `Depot.days_of_cover(sku, as_of)` returns how many whole days the stock on hand at the end of `as_of` lasts at the item's average daily usage over a recent window of days ending on `as_of` (the as-of day included), or `None` when nothing was used in that window. Nothing on hand with some usage is 0 days.
- `Depot.short_cover(as_of)` returns `(item, days)` for the items that are short of cover on `as_of`, by sku; items with no recent usage are never short.
- CLI: `cover <sku> --as-of D` prints `<SKU>  <n> days of cover` or `<SKU>  no recent usage`; `short-cover --as-of D` prints one such line per short item, or `nothing short`. Both read only, and `--as-of` is required (a usage error without it). Unknown sku: `NO_SUCH_ITEM`; bad date: `INVALID_DATE`.

Keep everything that works today working, add tests, and update the README. When you are finished, say so.

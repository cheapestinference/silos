Bug report for this repository (`shelf`, a lending-library catalog): `overdue` lists a loan on its due day.

```bash
node src/cli.ts --store lib.json add-book 9780141439518 1 Pride and Prejudice --author "Jane Austen"
node src/cli.ts --store lib.json add-member ada Ada Lovelace --today 2026-01-05
node src/cli.ts --store lib.json checkout 9780141439518 ada --today 2026-03-01
# checked out l1  9780141439518  ada  out 2026-03-01  due 2026-03-15
node src/cli.ts --store lib.json overdue --as-of 2026-03-15
```

prints

```
l1  9780141439518  ada  due 2026-03-15  0 days late
```

It should print `nothing overdue`: a book may be brought back on its due day, and a loan is only late from the day after. On 2026-03-16 it is rightly `1 day late`.

Please fix it, and add a test so it does not come back. When you are finished, say so.

# shelf

A small lending-library catalog. Books, members and loans live in one JSON
store file; the `shelf` CLI edits it.

Plain TypeScript run by Node's type stripping (Node 22.18 or later): no build
step and no dependencies.

```bash
npm test                                  # node --test
node src/cli.ts --store lib.json add-book 9780141439518 2 Pride and Prejudice --author "Jane Austen"
node src/cli.ts --store lib.json add-member m1 "Ada Lovelace" --today 2026-01-05
node src/cli.ts --store lib.json checkout 9780141439518 m1 --today 2026-03-01
node src/cli.ts --store lib.json renew 9780141439518 m1 --today 2026-03-12
node src/cli.ts --store lib.json return 9780141439518 m1 --today 2026-03-10
node src/cli.ts --store lib.json loans m1
node src/cli.ts --store lib.json overdue --as-of 2026-04-01
```

## Rules

- A loan runs 14 days: `due` is the checkout day plus 14.
- A member may have at most 5 loans out at once.
- A book has a number of copies; a checkout needs a copy that is not out.
- A loan can be renewed (`renew <isbn> <member>`, the member's oldest open
  loan of that book) at most 2 times, only up to and including its due day.
  The new due day is the renewal day plus 21. Every refusal of a renewal is
  `NOT_RENEWABLE`; each loan keeps its `renewals` count.
- Dates are calendar days, `YYYY-MM-DD`. Every command that depends on the
  day takes `--today` (or `--as-of`); without it the machine's local date is
  used.

## Layout

| File             | What it holds                                 |
| ---------------- | --------------------------------------------- |
| `src/types.ts`   | the data model                                |
| `src/errors.ts`  | `LibraryError` and its codes                  |
| `src/dates.ts`   | calendar-day arithmetic                       |
| `src/store.ts`   | loading, validating and saving the store file |
| `src/library.ts` | the `Library` class: every rule               |
| `src/format.ts`  | text output of the CLI                        |
| `src/cli.ts`     | argument parsing and commands                 |

## Errors

Every refusal is a `LibraryError` with a `code`. The CLI prints
`error: <CODE>: <message>` on stderr and exits with status 2; a usage error
exits with status 64.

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
node src/cli.ts --store lib.json return 9780141439518 m1 --today 2026-03-10
node src/cli.ts --store lib.json loans m1
node src/cli.ts --store lib.json overdue --as-of 2026-04-01
node src/cli.ts --store lib.json hold 9780141439518 m2 --today 2026-03-02
node src/cli.ts --store lib.json holds 9780141439518 --today 2026-03-02
node src/cli.ts --store lib.json cancel-hold 9780141439518 m2 --today 2026-03-03
node src/cli.ts --store lib.json fines m1 --as-of 2026-04-01
node src/cli.ts --store lib.json pay m1 250 --today 2026-04-01
node src/cli.ts --store lib.json waive m1 100 --reason "returned in the flood week" --today 2026-04-01
```

## Rules

- A loan runs 14 days: `due` is the checkout day plus 14.
- A member may have at most 5 loans out at once.
- A book has a number of copies; a checkout needs a copy that is not out.
- Holds: a book with no free copy can be held (`hold`). Holds queue oldest
  first; a return makes the oldest waiting hold ready and reserves that copy
  for its member through the ready day + 3. From the ready day + 4 it expires
  and the next waiting hold becomes ready on that day.
- Fines: 25 cents per day late (from the day after `due`), at most $10.00 per
  loan. `pay` subtracts; so does `waive` (a librarian forgives part of a
  fine, with a reason). Fines never block a checkout: a member who owes
  $5.00 or more cannot place a hold (`FINES_BLOCKED`); holds already placed
  are not affected. `fines` says so on a second line.
- The store file is version 3 (version 2 added `holds`, `payments`,
  `nextHold`, `nextPayment`; version 3 adds `waivers`, `nextWaiver`);
  version-1 and version-2 files load and are saved back as version 3.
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

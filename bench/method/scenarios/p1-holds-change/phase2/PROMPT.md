A change to yesterday's holds and fines work in `shelf`. The front desk says blocking checkouts over fines is too harsh: people still need to borrow. Keep everything else as it is, keep the store file backward compatible, and add tests for what you change.

## Fines block holds, not checkouts

- `checkout` no longer looks at fines: drop `FINES_BLOCKED` from it. Its order of checks becomes `NO_SUCH_BOOK`, `NO_SUCH_MEMBER`, `LIMIT_REACHED`, then availability.
- Instead, `placeHold` is refused with `FINES_BLOCKED` when the member owes 500 cents or more on that day. Its order of checks: `NO_SUCH_BOOK`, `NO_SUCH_MEMBER`, `FINES_BLOCKED`, then `AVAILABLE`, `ALREADY_BORROWED`, `DUPLICATE` as today. Holds already placed are not touched, and a ready hold can still be collected.

## Waivers

- `Library.waive(memberId, cents, reason, today)` lets a librarian forgive part of what a member owes. It records `{ id, memberId, cents, on, reason }` (ids `w1`, `w2`, …; `reason` trimmed). `cents` must be a positive whole number and `reason` must not be blank (`INVALID_ARGUMENT`); `cents` must be at most what they owe on `today` (`OVERPAYMENT`, as for a payment).
- `finesOwed` subtracts waivers like payments, never below 0.

## Store

- The store file becomes version 3: it adds `waivers` and `nextWaiver`. Version-1 and version-2 files still load (with no waivers) and are written back as version 3 on the next save. Validate waivers like payments (a waiver also needs a non-blank `reason`).

## CLI

- `waive <member> <cents> --reason <text> [--today D]` prints `waived $<d.cc>, <member> owes $<d.cc>`. Without `--reason` it is a usage error.
- `fines <member>` keeps its line and, when the member owes $5.00 or more, prints a second line `holds blocked until <member> owes less than $5.00`.

Update the README. When you are finished, say so.

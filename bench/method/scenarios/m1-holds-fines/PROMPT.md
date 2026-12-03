In this repository (`shelf`, a lending-library catalog), add **holds** and **overdue fines**. Keep everything that works today working, keep the store file backward compatible, and add tests for what you build. The behaviour below is the contract; how you structure the code is up to you.

## Holds

- `Library.placeHold(isbn, memberId, today)` returns the new hold `{ id, isbn, memberId, placed, status, readyOn }`. Ids are `h1`, `h2`, … in creation order. A new hold has `status: "waiting"` and `readyOn: null`.
- A hold can only be placed when no copy is available to that member right now. Refusals (`LibraryError` codes): unknown book `NO_SUCH_BOOK`, unknown member `NO_SUCH_MEMBER`, a copy is available `AVAILABLE`, the member already has a copy of that book out `ALREADY_BORROWED`, the member already has a waiting or ready hold on that book `DUPLICATE`.
- `Library.holdsOf(isbn)` returns the book's open holds (waiting and ready), oldest first. `Library.cancelHold(isbn, memberId, today)` sets that member's open hold to `"cancelled"` and returns it; with none, `NO_HOLD`. If the cancelled hold was ready, its copy goes to the next waiting hold, as on a return on `today`.
- When a copy is returned and the book has a waiting hold, the oldest waiting hold becomes `"ready"` with `readyOn` = the return day. A ready hold reserves one copy for its member: `Library.available(isbn)` counts copies that are neither out nor reserved.
- A ready hold stays valid through `readyOn + 3` days and is `"expired"` from `readyOn + 4` days on. When it expires, the next waiting hold (if any) becomes ready with `readyOn` = the day of the expiry (`readyOn + 4` of the expired one). Expiry is applied before every operation that takes a `today`.
- `checkout`: a member with a ready hold on the book takes the reserved copy (the hold becomes `"fulfilled"`). Otherwise the checkout needs a copy that is neither out nor reserved; when every free copy is reserved for other members it is refused with `RESERVED` (still `UNAVAILABLE` when every copy is out). A member who checks out a book while holding a waiting hold on it has that hold `"fulfilled"` too.

## Fines

- A loan is late from the day after its `due` day. Its fine is 25 cents per late day — counted up to the return day, or up to the given day while it is still out — capped at 1000 cents per loan.
- `Library.finesOwed(memberId, asOf)` returns the member's total fines in cents up to `asOf`, minus everything they paid, never below 0.
- `Library.pay(memberId, cents, today)` records a payment `{ id, memberId, cents, on }` (ids `p1`, `p2`, …). `cents` must be a positive whole number (`INVALID_ARGUMENT`) and at most what they owe on `today` (`OVERPAYMENT`).
- A checkout is refused with `FINES_BLOCKED` when the member owes 500 cents or more on that day. Order of checks in `checkout`: `NO_SUCH_BOOK`, `NO_SUCH_MEMBER`, `FINES_BLOCKED`, `LIMIT_REACHED`, then availability.

## Store

- The store file becomes version 2: it adds `holds`, `payments`, `nextHold` and `nextPayment`. A version-1 file still loads (as no holds and no payments) and is written back as version 2 on the next save. Validate the new parts like the old ones.

## CLI

Every new command takes `--today D` (or `--as-of D` for `fines`) like the existing ones. Money prints as dollars with two decimals.

- `hold <isbn> <member>` prints `hold <id> placed: <isbn> for <member> (position <n>)`, where n is its place among the book's open holds, counting from 1.
- `cancel-hold <isbn> <member>` prints `hold <id> cancelled`.
- `holds <isbn>` prints one line per open hold, `<id>  <member>  waiting` or `<id>  <member>  ready until <readyOn + 3>`, or `no holds`.
- `return` keeps its line and, when the return made a hold ready, prints a second line `hold <id> ready for <member> until <readyOn + 3>`.
- `fines <member>` prints `<member> owes $<d.cc>`.
- `pay <member> <cents>` prints `paid $<d.cc>, <member> owes $<d.cc>`.

Update the README for the new rules and commands. When you are finished, say so.

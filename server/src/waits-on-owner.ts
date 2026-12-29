// waits-on-owner.ts — which inbox rows wait on the owner: what Needs you
// lists and what every count of it says. One predicate for the server (the
// count GET /api/apps carries) and the web (lib/home.ts isWaiting). Pure.
//
// A task line never waits (it is Yours to do's and Working now's quiet line);
// an engine row waits only when Silos refuses something on it; an unwired
// engine, a newer Silos or a newer engine stop nothing; a task row waits only
// when it is more than routine.
export function waitsOnOwner(i: { kind: string; urgency: string; item?: unknown }): boolean {
  if (i.kind === 'taskLine') return false
  if (i.kind === 'engineCompat') return i.urgency !== 'routine'
  if (i.kind === 'engineUnwired' || i.kind === 'silosUpdate' || i.kind === 'engineUpdate') return false
  const taskRow = i.kind === 'silo' && (i.item as { parent?: unknown } | undefined)?.parent !== undefined
  return !taskRow || i.urgency !== 'routine'
}

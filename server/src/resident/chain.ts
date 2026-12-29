// resident/chain.ts — loops between automations. A run carries its chain
// (Run.chain): the automations whose runs led to it, whatever the trigger. A
// cause Silos can attribute to a run — a file it wrote, a webhook it called, a
// conversation of its own that asks — never fires an automation that already
// led to that run. A clock, the owner and an outside call start with no chain.

/** A run, as the cause of another. */
export interface CausingRun {
  automationId: string
  chain: readonly string[] // Run.chain
}

/** What a cause made by `runs` means for automation `id`: `loop` — the runs
 *  that `id` itself led to (or its own); with none, it may fire, carrying
 *  `chain`. */
export function follow<R extends CausingRun>(id: string, runs: readonly R[]): { loop: R[]; chain: string[] } {
  return {
    loop: runs.filter((r) => r.automationId === id || r.chain.includes(id)),
    chain: [...new Set(runs.flatMap((r) => [...r.chain, r.automationId]))],
  }
}

/** The skip's reason: `how` the cause came («called by», «changed during»),
 *  then the runs of `by` (automation ids) that made it. */
export function loopReason(how: string, id: string, by: readonly string[], nameOf: (id: string) => string): string {
  const others = by.filter((x) => x !== id).map((x) => `«${nameOf(x)}»`)
  const who = [...(by.includes(id) ? ['its own run'] : []), ...(others.length > 0 ? [`a run of ${others.join(' and ')} that this automation had led to`] : [])]
  return `${how} ${who.join(' and ')} — running again would go round in a loop`
}

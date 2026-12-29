// apps/target.ts — the seam between the instance engine (instances.ts) and
// the hands of each target of the catalog (catalogs.md «Targets»). The engine
// owns the record, the state machine, the guards, the versions (upgrade,
// rollback, failedVersion, the switch), the sign-in capture and the keepers'
// messages; a target only says how ITS steps are carried out: what must be
// had before anything moves, how a release is put in place and brought up
// over the instance's data and asked health, how what runs is stopped, how
// the instance is taken down at retire, and whether it still lives.
//
// `this-machine` is built inside the engine over a MachineHost (machine.ts);
// `railway` is apps/railway.ts. A target never writes the record behind the
// engine's back: it patches it through `TargetContext.set`, which persists.
import type { InstanceRecord } from './instances.js'
import type { ApprovedSteps } from './steps.js'

// a step that did not come up: which (the catalog's step name) and why, in words
export interface StepFailure {
  step: string
  words: string
}

// the holder a step runs for: once cancelled it moves nothing more, and
// `signal` aborts what it is waiting on
export interface TargetJob {
  readonly cancelled: boolean
  readonly signal: AbortSignal
}

export type Prepared = { ok: true; ctx: unknown } | { ok: false; refused: string }

export interface TargetHands {
  // its address opens from the kernel's machine only (this-machine)
  readonly localOnly: boolean
  // what must be had before anything moves (a runtime…) — refused in words,
  // nothing touched; `ctx` rides to put/run
  prepare(r: InstanceRecord, steps: ApprovedSteps, job: TargetJob): Promise<Prepared>
  // the upstream's newest stable release inside the line (anonymous)
  newest(pkg: string, line?: string): Promise<string | null>
  // whether `version` can be brought up again without fetching it (a
  // machine: its release folder is still there; an image: always)
  hasRelease(r: InstanceRecord, version: string): boolean
  // put the release in place beside the running one — nothing is stopped
  put(r: InstanceRecord, steps: ApprovedSteps, ctx: unknown, version: string, job: TargetJob): Promise<StepFailure | null>
  // bring the release up over the instance's data and ask health within the
  // window. null: it answers (the record holds its url and version). A
  // failure leaves nothing of THAT start running.
  run(r: InstanceRecord, steps: ApprovedSteps, ctx: unknown, version: string, job: TargetJob): Promise<StepFailure | null>
  // before another release is brought up over the same data (an upgrade,
  // a rollback): what must stop first
  switchOver(r: InstanceRecord): Promise<void>
  // stop what runs — the instance's install, data and address stay
  halt(r: InstanceRecord): Promise<'stopped' | 'gone' | 'stuck'>
  // still running, as the target sees it (supervision; a kernel restart's
  // take-back). false: the kernel starts it again after a growing wait.
  live(r: InstanceRecord): Promise<boolean>
  // GET of the declared health path at the instance's own address
  healthy(r: InstanceRecord): Promise<boolean>
  // `signin.mint`: the declared command run beside the live app, its output
  // in memory alone (absent: this target has no such command). `failed`: in
  // words, never its output
  mint?(r: InstanceRecord, steps: ApprovedSteps, signal: AbortSignal, origin?: string): Promise<{ output: string } | { failed: string }>
  // `machines`: the declared command run beside the live app, what it printed
  // on its standard output (absent: this target has no such command). null: it failed
  machines?(r: InstanceRecord, steps: ApprovedSteps, signal: AbortSignal): Promise<string | null>
  // at retire, after halt: give back what the target lent (a port, an
  // address), move installed releases to the trash — never the data.
  // Answers where the data stays, in words the owner can act on.
  takeDown(r: InstanceRecord, trashFolder: () => string): Promise<{ data?: string }>
  // a retired instance whose data is gone (it then says nothing any more)
  dataGone(r: InstanceRecord): boolean
  // the steps as they ran, for the keepers' message
  ran(r: InstanceRecord, version: string): string
}

// what the engine lends a target built outside it
export interface TargetContext {
  // patch the record and persist it (the only way a target writes it)
  set(r: InstanceRecord, patch: Partial<InstanceRecord>): void
  // a Vault entry by name (the owner's, for the whole install)
  secret(name: string): string | null
  // the secret values of the instance, masked in every text it keeps
  masks(r: InstanceRecord): Array<{ name: string; value: string }>
  // the engine's sink for the app's output, line by line: the first sign-in
  // match into memory alone, the rest into a masked tail
  output(r: InstanceRecord, signin: string | null, url: string): (line: string) => void
  now(): number
}

export type TargetFactory = (ctx: TargetContext) => TargetHands

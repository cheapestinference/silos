// SiloReview.tsx — what the owner consents to, as the server derived it, and
// the state of weighing it (the binding, the automation, the picks). Drawn by
// the install dialog (SiloReviewPage) and, folded, by the sheet that adds an
// app (AddAppSheet): one reading, so both say the same and approve the same.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, HelpCircle, X } from 'lucide-react'
import { useStore } from '../../store'
import { api, ApiError, type AddGesture, type Approved } from '../../lib/api'
import {
  approveBlockers,
  KERNEL_PRODUCER,
  kernelReadWords,
  locationWords,
  producerChoices,
  promptGist,
  prose,
  proseList,
  slotPlace,
  splitLocations,
} from '../../lib/silo-install'
import type { SiloConsequences } from '../../lib/types'
import { LookPair } from './SiloLook'
import { ConductUnits } from './SiloConduct'
import { agentNameIn } from '../../lib/agent-name'

const sentence = (x: string): string => x.charAt(0).toUpperCase() + x.slice(1)

// the owner's pick for each conduct slot another silo fills — «keep» unless
// changed; nothing is sent when nothing clashes
function conductPicks(c: SiloConsequences, picks: Record<string, 'use' | 'keep'>): { conduct?: Record<string, 'use' | 'keep'> } {
  const clashing = (c.derived.conduct ?? []).filter((u) => u.clash)
  return clashing.length > 0 ? { conduct: Object.fromEntries(clashing.map((u) => [u.slot, picks[u.slot] ?? u.clash!.default])) } : {}
}

function SectionLabel({ children }: { children: string }) {
  return (
    <div className="flex items-center gap-3">
      <h3 className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-3">{children}</h3>
      <span aria-hidden="true" className="h-px flex-1 bg-line" />
    </div>
  )
}

// One slot of the preview, in the typography it will have where it lands:
// the pulse in the display face Home's sentence uses, a Needs you row with
// its urgency eyebrow, everything else as the plain line Silos says.
// A slot that starts OFF says so under its place — it is turned on later
// from the silo's page, never by approving.
function SlotSpecimen({ c, slot, says, off = false }: { c: SiloConsequences; slot: string; says: string | null; off?: boolean }) {
  const name = c.name ?? c.id
  const preview = c.derived.preview
  let body: React.ReactNode
  if (slot === 'pulse') {
    body = says ? (
      <p className="font-display text-[18px] leading-snug text-ink">
        {name}: {says}.
      </p>
    ) : (
      <p className="text-[13px] text-ink-3">no sentence yet</p>
    )
  } else if (slot === 'needs-you' && preview) {
    body = (
      <ul className="flex flex-col gap-2">
        {preview.needsYou.map((n, i) => (
          <li key={i}>
            <span className="block font-mono text-[11px] text-ink-2">
              {name.toLowerCase()} · {n.urgency}
              {n.audience === 'producer-agent' ? ' · goes to the producer, not you' : ''}
            </span>
            {n.row ? (
              <span className="block text-[14px] leading-snug text-ink">
                {n.row}
                {n.matches > 1 ? <span className="ml-2 font-mono text-[11px] text-ink-3">and {n.matches - 1} more like it</span> : null}
              </span>
            ) : (
              <span className="block text-[13px] leading-snug text-ink-3">
                nothing matches right now{n.sample ? <> — it would read like «{n.sample}»</> : null}
              </span>
            )}
          </li>
        ))}
      </ul>
    )
  } else {
    body = <p className="text-[13.5px] text-ink">{says ?? '—'}</p>
  }
  return (
    <div className="grid grid-cols-1 gap-x-6 gap-y-1 py-3 sm:grid-cols-[11rem_1fr]">
      <span className="font-mono text-[11px] text-ink-3 sm:pt-1">
        {slotPlace(slot)}
        {off ? (
          <span className="block text-ink-2" data-testid="silo-review-slot-off">
            starts off — turn it on from its page
          </span>
        ) : null}
      </span>
      <div className={off ? 'min-w-0 opacity-60' : 'min-w-0'}>{body}</div>
    </div>
  )
}

// One source: the places holding something, listed; the empty ones counted
// on one line that unfolds in place (lib/silo-install splitLocations).
// an update's changes as the validator writes them, folded under the plain words
export function ChangesAsWritten({ lines }: { lines: string[] }) {
  return lines.length > 0 ? (
    <details className="mt-2.5 text-[12.5px] text-ink-2">
      <summary className="cursor-pointer rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta/40">
        Everything that changes
      </summary>
      <ul className="mt-2 flex max-w-[62ch] flex-col gap-1.5">
        {lines.map((l) => (
          <li key={l} className="break-words font-mono text-[11.5px] leading-snug text-ink-2">
            {l}
          </li>
        ))}
      </ul>
    </details>
  ) : null
}

function ReadsOf({ r }: { r: SiloConsequences['derived']['reads'][number] }) {
  const [open, setOpen] = useState(false)
  // a kernel source reads no files: the catalog's words, never a path
  if (r.root === 'kernel') {
    return (
      <li data-testid="silo-review-kernel-read">
        <p className="font-mono text-[11.5px] text-ink-2">{r.convention ?? `kernel:${r.kind ?? '?'}`}</p>
        <p className="mt-1 text-[13.5px] text-ink">{kernelReadWords(r)}</p>
      </li>
    )
  }
  const { listed, quiet } = splitLocations(r.locations)
  const row = (l: (typeof r.locations)[number]): React.ReactNode => (
    <li key={l.location} className="flex items-baseline gap-3 border-b border-line/50 py-1">
      <span className="min-w-0 flex-1 break-all font-mono text-[11px] text-ink">{l.path}</span>
      <span className={`shrink-0 font-mono text-[11px] ${l.exists ? 'text-ink-2' : 'text-ink-3'}`}>{locationWords(l)}</span>
    </li>
  )
  return (
    <li>
      <p className="font-mono text-[11.5px] text-ink-2">
        {r.convention ?? `${r.root}:${r.glob}`} · {r.parser}
      </p>
      <ul className="mt-1 flex flex-col">
        {listed.map(row)}
        {open ? quiet.map(row) : null}
      </ul>
      {quiet.length > 0 ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="mt-1 font-mono text-[11px] text-ink-3 underline-offset-2 hover:text-ink hover:underline"
          data-testid="silo-review-quiet-places"
        >
          {open
            ? 'hide the empty places'
            : `${listed.length > 0 ? `and ${quiet.length} more` : quiet.length} place${quiet.length === 1 ? '' : 's'} with nothing there yet — show`}
        </button>
      ) : null}
      {typeof r.truncated === 'string' ? <p className="mt-1 font-mono text-[11px] text-ink-3">{r.truncated}</p> : null}
    </li>
  )
}

// The apps a silo brings (spec.apps), as the owner consents to them: per
// target, the target's own words first (what the app can reach there, what
// it bills), then every step exactly as the manifest writes it —
// placeholders kept, argv whole — and each secret with where it goes.
function AppsItRuns({ apps, starts }: { apps: NonNullable<SiloConsequences['derived']['apps']>; starts: boolean }) {
  return (
    <div className="mt-3 flex max-w-[68ch] flex-col gap-5">
      {apps.map((app) => (
        <div key={app.id}>
          <p className="text-[13.5px] text-ink">
            <strong className="font-semibold">{app.name}</strong>, from{' '}
            {app.upstream.github ? 'the releases its publisher makes on GitHub at' : 'the npm package'}{' '}
            <span className="font-mono text-[12.5px]">{app.upstream.github ?? app.upstream.npm}</span>
            {app.upstream.line ? (
              <>
                , releases of its line <span className="font-mono text-[12.5px]">{app.upstream.line}</span>
              </>
            ) : null}
            .
          </p>
          {app.targets.map((t) => (
            <div key={t.target} className="mt-3 border-l-2 border-line pl-3.5" data-testid={`silo-review-app-${app.id}-${t.target}`}>
              <h4 className="text-[13px] font-semibold text-ink">On {t.where}</h4>
              <ul className="mt-1 flex flex-col gap-0.5">
                {t.says.map((w) => (
                  <li key={w} className="text-[13px] text-ink">
                    {sentence(w)}.
                  </li>
                ))}
              </ul>
              <dl className="mt-2 grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-1">
                {t.steps.map((st, i) => (
                  <div key={`${st.step}-${i}`} className="contents">
                    <dt className="font-mono text-[11px] leading-[19px] text-ink-3">{st.step}</dt>
                    <dd className="min-w-0 break-words font-mono text-[12px] leading-[19px] text-ink">{st.says}</dd>
                  </div>
                ))}
                {t.secrets.map((x) => (
                  <div key={x.name} className="contents">
                    <dt className="font-mono text-[11px] leading-[19px] text-ink-3">secret</dt>
                    <dd className="min-w-0 text-[12.5px] leading-[19px] text-ink-2">
                      <span className="font-mono text-[12px] text-ink">{x.name}</span> {x.optional ? 'optional' : 'required'} — {x.goes}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      ))}
      <p className="text-[13px] text-ink-2">
        {starts
          ? '«Add and start» approves exactly this, then starts it.'
          : 'Approving installs and starts nothing. Each one comes to life when you press Start on its page.'}
      </p>
    </div>
  )
}

export interface SiloReview {
  c: SiloConsequences | null
  missing: boolean
  error: string | null
  setError: (e: string | null) => void
  chosen: string[] | null
  toggle: (id: string) => void
  automation: boolean
  setAutomation: (on: boolean) => void
  picks: Record<string, 'use' | 'keep'>
  setPicks: (f: (p: Record<string, 'use' | 'keep'>) => Record<string, 'use' | 'keep'>) => void
  blockers: string[]
  /** approves exactly what is shown (and, with a gesture, starts it); a
   *  refusal is said, null, and what the server now derives re-read */
  approve: (gesture?: AddGesture) => Promise<Approved | null>
}

// `ready`: its submission exists (the sheet makes its own first)
export function useSiloReview(siloId: string, ready = true): SiloReview {
  const [c, setC] = useState<SiloConsequences | null>(null)
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [chosen, setChosen] = useState<string[] | null>(null) // null until the proposal arrives
  const [automation, setAutomation] = useState(false) // opt-in: nothing activates by itself
  // the owner's pick per conduct slot another silo fills («keep» unless chosen)
  const [picks, setPicks] = useState<Record<string, 'use' | 'keep'>>({})
  const seq = useRef(0)

  // the consequences for a binding (null = Silos' own proposal). Answers
  // that arrive out of order are dropped: the newest ask wins.
  // keepError: a re-read after a refusal must not erase the refusal
  const fetchFor = useCallback(
    async (producers: string[] | null, keepError = false): Promise<void> => {
      const n = ++seq.current
      try {
        const next = await api.silos.consequences(siloId, producers ?? undefined)
        if (n !== seq.current) return
        setC(next)
        if (!keepError) setError(null)
        setChosen((prev) => prev ?? next.derived.proposedProducers)
      } catch (e) {
        if (n !== seq.current) return
        if (e instanceof ApiError && e.status === 404) setMissing(true)
        else setError(e instanceof Error ? e.message : String(e))
      }
    },
    [siloId],
  )

  useEffect(() => {
    if (ready) void fetchFor(null)
  }, [fetchFor, ready])

  function toggle(id: string): void {
    const next = chosen?.includes(id) ? chosen.filter((x) => x !== id) : [...(chosen ?? []), id]
    setChosen(next)
    void fetchFor(next)
  }

  // the server's answer, or null when it refused (said in `error`)
  async function approve(gesture: AddGesture = {}): Promise<Approved | null> {
    if (!c || !chosen) return null
    try {
      // the slots the dialog showed as «starts off» go with the approval, so
      // what it showed is what lands (a builtin's born-off pulse; an update
      // keeps the owner's switches)
      return (
        (await api.silos.approve(siloId, {
          digest: c.digest,
          producers: chosen,
          automation: automation && c.derived.proposedAutomation !== null,
          slotsOff: c.derived.slots.filter((s) => s.off === true).map((s) => s.slot),
          ...conductPicks(c, picks),
          ...gesture,
        })) ?? { kind: c.kind, silo: null }
      )
    } catch (e) {
      // the server's own refusal, said — and what it now derives, re-read
      setError(e instanceof Error ? e.message : String(e))
      void fetchFor(chosen, true)
      return null
    }
  }

  return {
    c,
    missing,
    error,
    setError,
    chosen,
    toggle,
    automation,
    setAutomation,
    picks,
    setPicks,
    blockers: c && chosen ? approveBlockers(c, chosen) : [],
    approve,
  }
}

// `starts`: the gesture that approves also starts its apps (the sheet).
// `forApp`: the sheets that add or update an app show what is downloaded, what
// is run and what it is given; the standard's own matter (what it shows, what
// it reads, the author's words) is the silo's review, in Settings › Silos
export function SiloReviewBody({ r, c, starts = false, forApp = false }: { r: SiloReview; c: SiloConsequences; starts?: boolean; forApp?: boolean }) {
  const agents = useStore((s) => s.agents)
  const { chosen, toggle, automation, setAutomation, picks, setPicks } = r
  const [promptOpen, setPromptOpen] = useState(false)
  const [stateMapOpen, setStateMapOpen] = useState(false)
  const choices = useMemo(() => producerChoices(agents, c.derived.proposedProducers), [agents, c])
  const author = c.submittedBy === 'owner' ? 'the manifest’s' : `${c.submittedBy}’s`
  const said = c.authorSays
  const description = prose(said.description)
  const summary = prose(said.summary)
  const protocol = proseList(said.protocol)
  const contract = proseList(said.sync?.contract)
  const service = prose(said.sync?.service)
  const auto = c.derived.proposedAutomation ?? null
  // a silo that brings only a look: nothing to read, nobody to bind
  // (an update's lines are notes of the validator's too: said once, above)
  const notes = c.derived.notes.filter((n) => !c.derived.update?.lines.includes(n))
  const lookOnly =
    c.derived.look !== null &&
    c.derived.look !== undefined &&
    c.derived.reads.length === 0 &&
    (c.derived.producerRole === null || c.derived.producerRole === undefined)
  return (
    <>
      {/* an update opens on what changes, in the server's words — the
          owner decides over the difference, so it comes before all it
          shows and runs; each widening marked on its own line, the changes
          as written folded below */}
      {c.derived.update && !forApp ? (
        <section className="mt-7" aria-label="What changes">
          <SectionLabel>What changes</SectionLabel>
          <ul className="mt-2 flex flex-col gap-1">
            {c.derived.update.summary.lines.map((l) => (
              <li
                key={l.says}
                className={`flex items-baseline gap-2 text-[13px] ${l.effect === 'widens' ? 'text-ink' : 'text-ink-2'}`}
                {...(l.effect === 'widens' ? { 'data-testid': 'silo-review-loosening' } : {})}
              >
                <span aria-hidden="true" className={`font-mono text-[11px] ${l.effect === 'widens' ? 'text-terracotta-strong' : 'text-ink-3'}`}>
                  {l.effect === 'widens' ? '+' : '·'}
                </span>
                {l.says}
              </li>
            ))}
            {c.derived.update.summary.widens === false ? <li className="font-mono text-[11px] text-ink-3">nothing it may do widens</li> : null}
            {/* an update keeps the owner's off (server installer.ts):
                said before the approval, which lands on its page */}
            {c.derived.update.says ? (
              <li className="mt-1 text-[13px] text-ink" data-testid="silo-review-stays-off">
                {c.derived.update.says.charAt(0).toUpperCase() + c.derived.update.says.slice(1)}
              </li>
            ) : null}
          </ul>
          <ChangesAsWritten lines={c.derived.update.lines} />
        </section>
      ) : null}

      {/* what it will show you — the preview, rendered: the owner
          approves what they will SEE, not a list of nouns */}
      {forApp ? null : (
        <section className="mt-7" aria-label="What it will show you">
          <SectionLabel>What it will show you</SectionLabel>
          {c.derived.preview ? (
            <p className="mt-2 font-mono text-[11px] text-ink-3" data-testid="silo-review-basis">
              {c.derived.preview.basis}
            </p>
          ) : null}
          <div className="mt-2 rounded-xl border border-line bg-panel px-4 divide-y divide-line/70" data-testid="silo-review-preview">
            {c.derived.slots.map((s) => (
              <SlotSpecimen key={s.slot} c={c} slot={s.slot} says={s.says} off={s.off === true} />
            ))}
            {c.derived.preview?.list ? (
              <div className="grid grid-cols-1 gap-x-6 gap-y-1 py-3 sm:grid-cols-[11rem_1fr]">
                <span className="font-mono text-[11px] text-ink-3 sm:pt-0.5">Its page, a row</span>
                <p className="min-w-0 break-words font-mono text-[12px] text-ink-2">{c.derived.preview.list}</p>
              </div>
            ) : null}
            {c.derived.slots.length === 0 && !c.derived.preview?.list ? (
              <p className="py-3 text-[13px] text-ink-3">It asks for no place on Home — only its own page.</p>
            ) : null}
          </div>
        </section>
      )}

      {/* the look it brings (spec.theme), drawn from what the kernel
          resolved — approving makes it a choice, nothing changes */}
      {c.derived.look ? (
        <section className="mt-7" aria-label="What it brings" data-testid="silo-review-look">
          <SectionLabel>What it brings</SectionLabel>
          <p className="mt-2 max-w-[62ch] text-[13.5px] text-ink">
            {c.derived.look.name ? (
              <>
                A look, <strong className="font-semibold">{c.derived.look.name}</strong>. Approving adds it to Settings › Appearance beside the built-in looks;
                nothing changes on screen until someone chooses it, in their own browser.
              </>
            ) : (
              sentence(c.derived.look.says)
            )}
          </p>
          {c.derived.look.light && c.derived.look.dark && c.derived.look.name ? (
            <div className="mt-4">
              <LookPair siloId={c.id} decl={{ name: c.derived.look.name, light: c.derived.look.light, dark: c.derived.look.dark }} values />
            </div>
          ) : null}
        </section>
      ) : null}

      {/* what it tells your agents (spec.conduct): who reads it,
          the full words, what they replace, their size — and the
          owner's pick when another silo already says it */}
      {c.derived.conduct && c.derived.conduct.length > 0 ? (
        <section className="mt-7" aria-label="What it tells your agents" data-testid="silo-review-conduct">
          <SectionLabel>What it tells your agents</SectionLabel>
          <div className="mt-3 max-w-[62ch]">
            <ConductUnits
              units={c.derived.conduct}
              mode="review"
              nameOf={(id) => agentNameIn(agents, id)}
              picks={picks}
              onPick={(slot, v) => setPicks((p) => ({ ...p, [slot]: v }))}
            />
          </div>
        </section>
      ) : null}

      {c.derived.apps && c.derived.apps.length > 0 ? (
        <section className="mt-7" aria-label="What it runs" data-testid="silo-review-apps">
          <SectionLabel>What it runs</SectionLabel>
          <AppsItRuns apps={c.derived.apps} starts={starts} />
        </section>
      ) : null}

      {lookOnly ? null : (
        <>
          {/* the exact paths it reads, and what is there today */}
          {forApp ? null : (
            <section className="mt-7" aria-label="What it reads">
              <SectionLabel>What it reads</SectionLabel>
              {c.derived.reads.length === 0 ? (
                <p className="mt-2 max-w-[62ch] text-[13.5px] text-ink-2">
                  No files and no records — an edge-only silo keeps the relations you draw, and Silos holds them.
                </p>
              ) : null}
              <ul className="mt-2 flex flex-col gap-3">
                {c.derived.reads.map((r) => (
                  <ReadsOf key={r.source} r={r} />
                ))}
              </ul>
            </section>
          )}

          {/* who writes it: the role bound to real agents; what each needs.
          An app's keepers are asked here only when there are agents to bind */}
          {forApp && choices.length === 0 && !auto ? null : (
            <section className="mt-7" aria-label="Who writes it">
              <SectionLabel>Who writes it</SectionLabel>
              <p className="mt-2 max-w-[62ch] text-[13.5px] text-ink">
                {c.derived.producerRole === null || c.derived.producerRole === undefined ? (
                  'Nobody writes it but you: it keeps only the relations you draw on its page once it is installed — no agent writes them, and there is nobody to bind.'
                ) : c.derived.producerRole === KERNEL_PRODUCER ? (
                  'Silos itself keeps these records — kernel data, read-only. No agent writes them and there is nobody to bind.'
                ) : c.derived.bindsTo === 'keepers' ? (
                  <>
                    Silos keeps its apps alive itself. The agents you bind as <strong className="font-semibold">{c.derived.producerRole}</strong> get a message
                    when one of them fails; with nobody bound, a failure lands only in Needs you. You can bind nobody now and change it later on its page.
                  </>
                ) : c.derived.bindsTo === 'protocol' ? (
                  <>
                    Silos keeps its records itself. The agents you bind work in <strong className="font-semibold">{c.derived.producerRole}</strong>: they get
                    its instructions when they start and Silos wakes them on their tasks; the rest keep working as today. You can bind nobody now and change it
                    later on its page.
                  </>
                ) : c.derived.producerRole === 'any-agent' ? (
                  'Any agent may write its records. Bind agents to give them its instructions at start.'
                ) : (
                  <>
                    It asks for a <strong className="font-semibold">{c.derived.producerRole}</strong> to write its records. The agents you bind get its
                    instructions when they start; the rest get a one-line pointer.
                  </>
                )}
              </p>
              {c.derived.producerRole !== KERNEL_PRODUCER && c.derived.producerRole ? (
                <fieldset className="mt-2.5 flex flex-wrap gap-2" aria-label="Producers">
                  {choices.map((a) => {
                    const on = chosen?.includes(a.id) ?? false
                    return (
                      <label
                        key={a.id}
                        className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1 text-[12.5px] focus-within:ring-2 focus-within:ring-terracotta/40 ${on ? 'border-terracotta/50 bg-terracotta-soft text-ink' : 'border-line text-ink-2 hover:border-ink-3'}`}
                      >
                        <input type="checkbox" className="sr-only" checked={on} onChange={() => toggle(a.id)} aria-label={`Bind ${a.name}`} />
                        <span aria-hidden="true">{a.emoji}</span>
                        <span>{a.name}</span>
                        {a.proposed ? <span className="font-mono text-[10px] text-ink-3">proposed</span> : null}
                      </label>
                    )
                  })}
                </fieldset>
              ) : null}
              {c.derived.requirements.length > 0 ? (
                <ul className="mt-3 flex flex-col gap-1" data-testid="silo-review-requirements">
                  {c.derived.requirements.map((r) => (
                    <li key={r.what} className="flex items-baseline gap-2 text-[12.5px]">
                      <span aria-hidden="true" className={`translate-y-[1px] ${r.met === false ? 'text-terracotta' : 'text-ink-3'}`}>
                        {r.met === false ? <X size={12} /> : r.met ? <Check size={12} /> : <HelpCircle size={12} />}
                      </span>
                      <span className={r.met === false ? 'text-ink' : 'text-ink-2'}>{r.what}</span>
                    </li>
                  ))}
                </ul>
              ) : null}

              {auto ? (
                <div className="mt-4 rounded-xl border border-line px-4 py-3" data-testid="silo-review-automation">
                  <label className="flex cursor-pointer items-start gap-3">
                    <input
                      type="checkbox"
                      checked={automation}
                      onChange={(e) => setAutomation(e.target.checked)}
                      disabled={!auto.cron || !auto.agentId}
                      className="mt-1 accent-[var(--terracotta)]"
                    />
                    <span className="min-w-0">
                      <span className="block text-[13.5px] text-ink">
                        Also create the automation <strong className="font-semibold">{auto.name}</strong>
                      </span>
                      <span className="block font-mono text-[11px] text-ink-2">
                        {auto.says}
                        {auto.agentId ? ` · run by ${agentNameIn(agents, auto.agentId)}` : ' · no agent bound to run it'}
                      </span>
                    </span>
                  </label>
                  <div className="mt-2 pl-7">
                    <p className="text-[12.5px] text-ink-2">It would ask: «{promptGist(auto.prompt)}»</p>
                    <button
                      type="button"
                      onClick={() => setPromptOpen((v) => !v)}
                      className="mt-1 font-mono text-[11px] text-ink-3 underline-offset-2 hover:text-ink hover:underline"
                    >
                      {promptOpen ? 'hide the whole prompt' : 'show the whole prompt'}
                    </button>
                    {promptOpen ? (
                      <pre className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap rounded-lg bg-panel px-3 py-2 font-mono text-[11px] text-ink-2">
                        {auto.prompt}
                      </pre>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </section>
          )}
        </>
      )}

      {/* what Silos noticed and does not refuse */}
      {notes.length > 0 || c.derived.wants.length > 0 ? (
        <ul className="mt-5 flex flex-col gap-0.5 font-mono text-[11px] text-ink-3">
          {c.derived.wants.length > 0 ? (
            <li>
              loads without {c.derived.wants.length} field{c.derived.wants.length === 1 ? '' : 's'} this Silos does not know yet: {c.derived.wants.join(', ')}
            </li>
          ) : null}
          {notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}

      {/* the author's prose — a quote, set apart, never authority */}
      {!forApp && (description || summary || protocol.length > 0 || said?.sync) ? (
        <section className="mt-8" aria-label="In the author's words">
          <SectionLabel>{`In ${author} words`}</SectionLabel>
          <p className="mt-1.5 font-mono text-[10.5px] text-ink-3">quoted as written — Silos shows it and acts only on what it derived above</p>
          <blockquote className="mt-3 border-l-2 border-line pl-4 font-display text-[14.5px] leading-relaxed text-ink-2" data-testid="silo-review-author">
            {description ? <p>{description}</p> : null}
            {summary ? <p className="mt-2">{summary}</p> : null}
            {protocol.length > 0 ? (
              <ol className="mt-2 list-decimal pl-5">
                {protocol.map((p) => (
                  <li key={p} className="mt-0.5">
                    {p}
                  </li>
                ))}
              </ol>
            ) : null}
            {said?.sync ? (
              <div className="mt-3">
                <p className="text-ink">Its sync{service ? ` with ${service}` : ''} promises:</p>
                {contract.length > 0 ? (
                  <ul className="mt-1 list-disc pl-5">
                    {contract.map((l) => (
                      <li key={l} className="mt-0.5">
                        {l}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {said.sync.stateMap != null ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setStateMapOpen((v) => !v)}
                      className="mt-1.5 font-mono text-[11px] text-ink-3 underline-offset-2 hover:text-ink hover:underline"
                    >
                      {stateMapOpen ? 'hide its state map' : 'show its state map'}
                    </button>
                    {stateMapOpen ? (
                      <pre className="mt-1 overflow-x-auto rounded-lg bg-panel px-3 py-2 font-mono text-[11px] not-italic">
                        {JSON.stringify(said.sync.stateMap, null, 2)}
                      </pre>
                    ) : null}
                  </>
                ) : null}
              </div>
            ) : null}
          </blockquote>
        </section>
      ) : null}
    </>
  )
}

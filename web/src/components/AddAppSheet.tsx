// AddAppSheet.tsx — «I want this app running»: one gesture from «Add Orca» to
// Orca open. Opened over any page (store: addingApp) from Home's shelf, the
// Add page, Welcome and the app's tile in Settings › Silos.
//
// It submits the manifest Silos ships, says in plain words what the app is,
// where it comes from, which accounts of yours it will run on (chosen right
// here) and what it can reach — the lines the server's consent rule marks as
// minor folded, with the whole review, below — and one
// button that says both things it does: «Add and start». It is ONE request:
// the server approves, gives each engine its account and starts the app, so
// nothing of the gesture lives in this tab — reloaded half-way, the app says
// where it is. The sheet then only follows it until it runs, and opens it.
// Signing in and giving a secret it needs happen here, inside the sheet.
//
// Closed before the button, nothing stays: the submission it made is taken
// back. Closed after, the app keeps starting and the shelf shows it. A tab
// that died first leaves its submission: the app's card then says «Finish
// adding», and the sheet continues on that same one (the server keeps one per
// app, however many times it is asked).
import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { useStore } from '../store'
import { api, ApiError, type AddGesture, type EngineOffered } from '../lib/api'
import { comesFrom, engineOn, offerName, reachWords, type EnginePick } from '../lib/add-app'
import { whatItIs } from '../lib/apps'
import { FOCUS } from './AppFacts'
import { QUIET_BTN } from './AppOffer'
import { StartStages, Step, useFollowStart } from './AppStages'
import { SecretField } from './SecretField'
import { Sheet } from './Sheet'
import { EngineRow } from './silo/EngineRow'
import { SiloReviewBody, useSiloReview } from './silo/SiloReview'

const words = (e: unknown): string => (e instanceof Error ? e.message : String(e))

// asking   — the owner reads and chooses
// adding   — the one request is under way
// starting — the kernel fetches and starts it
// failed   — added but not running (`says`: why)
type Phase = { at: 'asking' | 'adding' | 'starting' | 'failed'; says?: string | null }

export function AddAppHost() {
  const id = useStore((s) => s.addingApp)
  return id ? <AddAppSheet key={id} id={id} /> : null
}

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-7">
      <h3 className="font-display text-[17px] leading-tight text-ink">{title}</h3>
      {children}
    </section>
  )
}

function ReachList({ words, testId }: { words: string[]; testId: string }) {
  return (
    <ul className="mt-2.5 flex max-w-[62ch] flex-col gap-1.5" data-testid={testId}>
      {words.map((w) => (
        <li key={w} className="text-pretty text-[13.5px] leading-snug text-ink-2">
          {w}
        </li>
      ))}
    </ul>
  )
}

function Disclosure({ open, onToggle, testId, children }: { open: boolean; onToggle: () => void; testId: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      data-testid={testId}
      onClick={onToggle}
      className={`flex min-h-11 w-full items-center gap-2 text-left text-[13.5px] font-medium text-ink hover:text-terracotta-strong ${FOCUS}`}
    >
      <ChevronRight size={15} aria-hidden="true" className={`shrink-0 text-ink-3 transition-transform ${open ? 'rotate-90' : ''}`} />
      {children}
    </button>
  )
}

function AddAppSheet({ id }: { id: string }) {
  const changePage = useStore((s) => s.changePage)
  const loadSilos = useStore((s) => s.loadSilos)
  const setAddingApp = useStore((s) => s.setAddingApp)
  const page = useStore((s) => s.page)
  // kept from the opening: once submitted it is on offer no more
  const [offer] = useState(() => useStore.getState().siloOffers?.find((o) => o.id === id) ?? null)
  const name = offer ? offerName(offer) : id

  const [submitted, setSubmitted] = useState(false)
  const [refused, setRefused] = useState<string | null>(null)
  const [engines, setEngines] = useState<EngineOffered[] | null>(null)
  // the Vault entries it cannot start without, held or not
  const [secrets, setSecrets] = useState<Array<{ name: string; held: boolean }>>([])
  const [picks, setPicks] = useState<Record<string, EnginePick>>({})
  const [phase, setPhase] = useState<Phase>({ at: 'asking' })
  const [whole, setWhole] = useState(false)
  const [more, setMore] = useState(false)
  // its record, once approved
  const [record, setRecord] = useState<{ key: string; app: string } | null>(null)
  const review = useSiloReview(id, submitted)
  const { c } = review
  const app = c?.derived.apps?.[0] ?? null
  const here = app?.targets.find((t) => t.target === 'this-machine') ?? null

  // `mine`: this sheet made the submission; `decided`: the owner pressed the
  // button — from then on closing takes nothing back
  const run = useRef({ asked: false, mine: false, decided: false, closed: false })
  const takeBack = useCallback((): void => {
    if (!run.current.mine || run.current.decided) return
    run.current.mine = false
    void Promise.resolve(api.silos.reject(id, null))
      .catch(() => {
        /* decided elsewhere */
      })
      .finally(() => {
        void loadSilos()
      })
  }, [id, loadSilos])
  const close = useCallback((): void => {
    run.current.closed = true
    takeBack()
    setAddingApp(null)
  }, [takeBack, setAddingApp])

  const readChoices = useCallback(async (): Promise<void> => {
    try {
      const r = await api.silos.enginesOffered(id)
      setEngines(r.engines)
      setSecrets(r.secrets)
    } catch (e) {
      setEngines((v) => v ?? [])
      setRefused(words(e))
    }
  }, [id])

  useEffect(() => {
    if (run.current.asked) return
    run.current.asked = true
    void (async () => {
      try {
        await api.silos.installAvailable(id)
        run.current.mine = true
        if (run.current.closed) {
          takeBack()
          return
        }
      } catch (e) {
        // one submission per id: the one already waiting is what is decided here
        if (!(e instanceof ApiError && e.status === 409 && typeof e.body === 'object' && e.body !== null && 'submission' in e.body)) {
          setRefused(words(e))
          return
        }
      }
      setSubmitted(true)
      await readChoices()
    })()
  }, [id, takeBack, readChoices])

  // the tab closed or reloaded on it: the same
  useEffect(() => {
    window.addEventListener('pagehide', takeBack)
    return () => window.removeEventListener('pagehide', takeBack)
  }, [takeBack])

  // another page (a door in here, the browser's Back): the sheet goes with this one
  const from = useRef(page)
  useEffect(() => {
    if (page !== from.current) close()
  }, [page, close])

  async function add(): Promise<void> {
    run.current.decided = true
    setPhase({ at: 'adding' })
    setRefused(null)
    // the same app's sheet in another tab may have taken the submission back,
    // or added the app already: asked for again, and a refusal of the approval
    // counts only while the app is not here
    try {
      await api.silos.installAvailable(id)
    } catch {
      /* there, or added: the approval says */
    }
    const accounts: NonNullable<AddGesture['accounts']> = {}
    for (const e of engines ?? []) {
      const on = engineOn(e, picks[`${e.app}/${e.engine}`]).runsOn[0]
      if (e.installed && on) (accounts[e.app] ??= {})[e.engine] = { account: on.account, ...(on.model !== undefined ? { model: on.model } : {}) }
    }
    const approved = await review.approve({ start: true, accounts })
    const its = approved?.apps?.[0]
    const there = approved ? null : ((await api.silos.apps().catch(() => null))?.apps.find((a) => a.silo === id && a.door) ?? null)
    void loadSilos()
    if (!approved && !there) {
      // nothing was added: asked again, over what holds now
      run.current.decided = false
      setPhase({ at: 'asking' })
      void readChoices()
      return
    }
    const app = its?.app ?? there?.app
    const key = its?.key ?? (there ? `platform/${there.id}` : null)
    if (app === undefined || key === null) {
      setPhase({ at: 'failed', says: `${name} was added, but nothing of it can be started here.` })
      return
    }
    setRecord({ key, app })
    if (its?.started) {
      setPhase({ at: 'starting' })
      return
    }
    // refused because it is on its way already (added from another tab): followed
    const state = await api.silos
      .record(id, key)
      .then((d) => d.record.state)
      .catch(() => null)
    if (state === 'starting' || state === 'running') setPhase({ at: 'starting' })
    else setPhase({ at: 'failed', says: its?.refused ?? `${name} is added and not started.` })
  }

  const following = phase.at === 'starting' ? record : null
  const at = useFollowStart(
    id,
    following?.key ?? null,
    async () => {
      await loadSilos()
      if (!run.current.closed) changePage({ kind: 'app', silo: id, app: following!.app })
    },
    (says) => setPhase({ at: 'failed', says }),
  )

  const itsPage = (): void => changePage(record ? { kind: 'silo', id, recordKey: record.key } : { kind: 'silo', id })
  // What waits under this id may not be what Silos ships (an agent's, a pasted
  // one): then nothing of the catalog's is said for it and there is no one
  // press — it is read and decided as a submission.
  const foreign = c !== null && c.catalog !== true
  const what = foreign ? null : whatItIs(name, offer?.description ?? (typeof c?.authorSays.description === 'string' ? c.authorSays.description : null))
  const error = review.error ?? refused
  const source = app ? comesFrom(app) : null
  const reach = here ? reachWords(here) : null
  const needs = here?.secrets.filter((x) => !x.optional) ?? []
  // what would stop the start: asked for here, never discovered after adding
  const missing = secrets.filter((x) => !x.held).map((x) => x.name)
  const blockers = [...review.blockers, ...(missing.length > 0 ? [`add ${missing.join(' and ')} to the Vault`] : [])]

  const asking = phase.at === 'asking'
  const footer =
    asking && foreign ? (
      <button type="button" data-testid="add-app-review-theirs" onClick={() => changePage({ kind: 'silo', id, review: true })} className={QUIET_BTN}>
        Read what was submitted
      </button>
    ) : asking ? (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
        <button
          type="button"
          data-testid="add-and-start"
          disabled={!c || engines === null || review.chosen === null || blockers.length > 0}
          onClick={() => void add()}
          className={`min-h-10 rounded-lg bg-terracotta-strong px-5 text-[14px] font-medium text-on-terracotta hover:opacity-90 disabled:opacity-50 max-md:min-h-11 max-md:w-full ${FOCUS}`}
        >
          Add and start
        </button>
        <p className="min-w-0 flex-1 text-pretty text-[12.5px] leading-snug text-ink-2" data-testid="add-app-foot">
          {blockers.length > 0
            ? `Not yet: ${blockers.join('; ')}`
            : 'Nothing is installed until you press it. It then updates by itself; its page changes that, and stops or retires it.'}
        </p>
      </div>
    ) : (
      <div className="flex items-center justify-between gap-4">
        <p className="text-pretty text-[12.5px] leading-snug text-ink-2">
          {phase.at === 'failed' ? 'Its page has its log, and Start to try again.' : 'You can close this. It keeps starting, and Home shows it.'}
        </p>
        {phase.at === 'failed' ? (
          <button type="button" data-testid="add-app-its-page" onClick={itsPage} className={QUIET_BTN}>
            {name}’s page
          </button>
        ) : null}
      </div>
    )

  return (
    <Sheet
      title={asking ? `Add ${name}` : phase.at === 'failed' ? `${name} did not start` : `Starting ${name}`}
      onClose={close}
      testId="add-app-sheet"
      footer={footer}
    >
      {asking && foreign ? (
        <p className="max-w-[52ch] pt-3 text-pretty text-[15px] leading-relaxed text-ink" data-testid="add-app-foreign">
          {c.submittedBy === 'owner' ? 'You' : c.submittedBy} submitted a version of {name} of {c.submittedBy === 'owner' ? 'your' : 'their'} own, and it waits
          for your decision. It is not the one Silos ships: read it, and approve or reject it, before adding {name}.
        </p>
      ) : asking ? (
        <div className="pt-3">
          {error ? (
            <p role="alert" className="mb-4 rounded-lg border border-terracotta/40 bg-terracotta-soft px-3 py-2 text-[12.5px] text-ink">
              {error}
            </p>
          ) : null}
          {what ? <p className="max-w-[52ch] text-pretty text-[15px] leading-relaxed text-ink">{what}</p> : null}
          {source ? (
            <p className="mt-1.5 text-pretty text-[13px] leading-relaxed text-ink-2">
              {source.by} Silos installs the newest {source.line ? `${source.line}.x ` : ''}release as it is published, without changing it.
            </p>
          ) : refused ? null : (
            <p className="mt-1.5 text-[13px] text-ink-3">Reading what it brings…</p>
          )}

          {engines && engines.length > 0 ? (
            <Part title="What it runs on">
              <div className="mt-3 flex flex-col gap-5">
                {engines.map((e) => {
                  const k = `${e.app}/${e.engine}`
                  return (
                    <EngineRow
                      key={k}
                      e={engineOn(e, picks[k])}
                      onSignedIn={() => {
                        setPicks((p) => {
                          const { [k]: _had, ...rest } = p
                          return rest
                        })
                        void readChoices()
                      }}
                      onPick={(account, model) => {
                        setPicks((p) => ({ ...p, [k]: { account, ...(model !== undefined ? { model } : {}) } }))
                        return Promise.resolve()
                      }}
                    />
                  )
                })}
              </div>
            </Part>
          ) : null}

          {needs.length > 0 ? (
            <Part title="What it needs from the Vault">
              <ul className="mt-2 flex flex-col gap-2 text-[13px] text-ink-2">
                {needs.map((x) => (
                  <li key={x.name}>
                    {missing.includes(x.name) ? (
                      <SecretField name={x.name} onAdded={() => void readChoices()} />
                    ) : (
                      <>
                        <span className="font-mono text-[12px] text-ink">{x.name}</span> <span className="text-ink-3">in the Vault</span>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </Part>
          ) : null}

          {reach ? (
            <Part title="What it can reach">
              <ReachList words={reach.open} testId="add-app-reach" />
            </Part>
          ) : null}

          {c ? (
            <div className="mt-7 divide-y divide-line border-t border-line">
              {reach && reach.folded.length > 0 ? (
                <div>
                  <Disclosure open={more} onToggle={() => setMore((v) => !v)} testId="add-app-more">
                    More about what it can reach
                  </Disclosure>
                  {more ? (
                    <div className="pb-3">
                      <ReachList words={reach.folded} testId="add-app-reach-more" />
                    </div>
                  ) : null}
                </div>
              ) : null}
              <div>
                <Disclosure open={whole} onToggle={() => setWhole((v) => !v)} testId="add-app-whole">
                  Everything it will run
                </Disclosure>
                {whole ? (
                  <div data-testid="add-app-review" className="-mt-3 pb-2">
                    <SiloReviewBody r={review} c={c} starts forApp />
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <ol className="pt-6" role="status" data-testid="add-app-progress">
          <Step state={phase.at === 'adding' && !record ? 'now' : 'done'} title={`${name} added`} />
          {phase.at === 'adding' ? (
            <Step state="next" title={`Downloading and starting ${name}`} />
          ) : (
            <StartStages name={name} at={at} {...(phase.at === 'failed' ? { failed: phase.says ?? null } : {})} />
          )}
          {phase.at === 'failed' ? null : <Step state="next" title={`Open ${name}`} />}
        </ol>
      )}
    </Sheet>
  )
}

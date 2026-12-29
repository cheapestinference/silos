// UpdateAppSheet.tsx — «A newer version of how this app runs is waiting»:
// opened by «See what changes» on the app's card, panel or page (AppUpdate.tsx).
// It says what changes, with the whole review folded below, and one button
// that applies it. Behind it the kernel's rules are the same as ever: the
// approval is the owner's, and approving a manifest whose steps changed is
// what starts a RUNNING instance again under them — one that is stopped is
// never started. The data and the accounts chosen stay with the instance.
import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { useStore } from '../store'
import { api, type AppGiven } from '../lib/api'
import { isUp } from '../lib/apps'
import { FOCUS } from './AppFacts'
import { QUIET_BTN } from './AppOffer'
import { StartStages, Step, useFollowStart } from './AppStages'
import { Sheet } from './Sheet'
import { ChangesAsWritten, SiloReviewBody, useSiloReview } from './silo/SiloReview'

export function UpdateAppHost() {
  const of = useStore((s) => s.updatingApp)
  return of ? <UpdateAppSheet key={of.id} silo={of.silo} id={of.id} /> : null
}

type Phase = { at: 'asking' | 'updating' | 'restarting' | 'failed'; says?: string | null }

function UpdateAppSheet({ silo, id }: { silo: string; id: string }) {
  const changePage = useStore((s) => s.changePage)
  const loadSilos = useStore((s) => s.loadSilos)
  const setUpdatingApp = useStore((s) => s.setUpdatingApp)
  const page = useStore((s) => s.page)
  const [app, setApp] = useState<AppGiven | null>(null)
  const [unread, setUnread] = useState<string | null>(null)
  const [phase, setPhase] = useState<Phase>({ at: 'asking' })
  const [whole, setWhole] = useState(false)
  const review = useSiloReview(silo)
  const { c } = review
  const key = `platform/${id}`
  const close = useCallback((): void => setUpdatingApp(null), [setUpdatingApp])
  const from = useRef(page)
  useEffect(() => {
    if (page !== from.current) close()
  }, [page, close])

  const read = useCallback(async (): Promise<AppGiven | null> => (await api.silos.apps()).apps.find((a) => a.id === id) ?? null, [id])
  useEffect(() => {
    let live = true
    read()
      .then((a) => {
        if (live) setApp(a)
      })
      .catch((e: unknown) => {
        if (live) setUnread(e instanceof Error ? e.message : String(e))
      })
    return () => {
      live = false
    }
  }, [read])

  const following = phase.at === 'restarting' ? key : null
  const at = useFollowStart(
    silo,
    following,
    async () => {
      await loadSilos()
      close()
    },
    (says) => setPhase({ at: 'failed', says }),
  )

  async function update(): Promise<void> {
    setPhase({ at: 'updating' })
    // as it is now, not as it was when the sheet opened: it may have been stopped
    let up = false
    try {
      up = isUp(await read())
    } catch {
      /* followed if the approval says it moved: see below */
    }
    if (!(await review.approve())) {
      setPhase({ at: 'asking' })
      return
    }
    void loadSilos()
    if (up) setPhase({ at: 'restarting' })
    else close()
  }

  const name = app?.name ?? c?.name ?? silo
  const up = isUp(app)
  const lines = c?.derived.update ?? null
  const asking = phase.at === 'asking'
  const gone = review.missing
  // the one press is for what Silos ships: anyone else's is read as a submission
  const foreign = c !== null && c.source !== 'shipped'
  const footer =
    asking && foreign ? (
      <button type="button" data-testid="update-app-review-theirs" onClick={() => changePage({ kind: 'silo', id: silo, review: true })} className={QUIET_BTN}>
        Read what was submitted
      </button>
    ) : asking ? (
      gone ? (
        <button type="button" onClick={close} className={QUIET_BTN}>
          Close
        </button>
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
          <button
            type="button"
            data-testid="update-app-apply"
            disabled={!c || app === null || review.chosen === null || review.blockers.length > 0}
            onClick={() => void update()}
            className={`min-h-10 rounded-lg bg-terracotta-strong px-5 text-[14px] font-medium text-on-terracotta hover:opacity-90 disabled:opacity-50 max-md:min-h-11 max-md:w-full ${FOCUS}`}
          >
            Update
          </button>
          <p className="min-w-0 flex-1 text-pretty text-[12.5px] leading-snug text-ink-2">
            {review.blockers.length > 0
              ? `Not yet: ${review.blockers.join('; ')}`
              : up
                ? `If what it runs changed, Silos restarts ${name} now. Its data stays, and so do the accounts you chose.`
                : `${name} is not running and stays so: its next Start runs the new version. Its data and accounts stay.`}
          </p>
        </div>
      )
    ) : (
      <div className="flex items-center justify-between gap-4">
        <p className="text-pretty text-[12.5px] leading-snug text-ink-2">
          {phase.at === 'failed'
            ? 'The update is approved. Its page has the log, and Start to try again.'
            : 'You can close this. It keeps going, and Home shows it.'}
        </p>
        {phase.at === 'failed' ? (
          <button type="button" onClick={() => changePage({ kind: 'silo', id: silo, recordKey: key })} className={QUIET_BTN}>
            {name}’s page
          </button>
        ) : null}
      </div>
    )
  const error = review.error ?? unread

  return (
    <Sheet
      title={asking ? `Update how Silos runs ${name}` : phase.at === 'failed' ? `${name} did not start` : `Updating ${name}`}
      onClose={close}
      testId="update-app-sheet"
      footer={footer}
    >
      {asking && foreign ? (
        <p className="max-w-[52ch] pt-3 text-pretty text-[15px] leading-relaxed text-ink">
          What waits for {name} was submitted by {c.submittedBy === 'owner' ? 'you' : c.submittedBy}, not shipped by Silos. Read it before deciding.
        </p>
      ) : asking ? (
        <div className="pt-3">
          {error ? (
            <p role="alert" className="mb-4 rounded-lg border border-terracotta/40 bg-terracotta-soft px-3 py-2 text-[12.5px] text-ink">
              {error}
            </p>
          ) : null}
          {gone ? <p className="text-[14px] text-ink">Nothing waits for {name} any more: the update was decided elsewhere.</p> : null}
          {!gone && !c ? <p className="text-[13px] text-ink-3">Reading what changes…</p> : null}
          {c ? (
            <>
              <p className="max-w-[52ch] text-pretty text-[15px] leading-relaxed text-ink">Silos has a newer way to run {name}.</p>
              {lines ? (
                <section className="mt-6">
                  <h3 className="font-display text-[17px] leading-tight text-ink">What changes</h3>
                  {/* the server's plain sentences: what widens first and marked */}
                  <ul className="mt-2.5 flex max-w-[62ch] flex-col gap-1.5" data-testid="update-app-changes">
                    {lines.summary.lines.map((l) => (
                      <li
                        key={l.says}
                        data-effect={l.effect}
                        className={`text-pretty break-words text-[13.5px] leading-snug ${l.effect === 'widens' ? 'font-medium text-ink' : l.effect === 'stays' ? 'text-ink-2' : 'text-ink'}`}
                      >
                        {l.effect === 'widens' ? <span className="text-terracotta-strong">New: </span> : null}
                        {l.says}
                      </li>
                    ))}
                  </ul>
                  <ChangesAsWritten lines={[...lines.loosening, ...lines.lines]} />
                </section>
              ) : null}
              <div className="mt-7 border-t border-line">
                <button
                  type="button"
                  aria-expanded={whole}
                  data-testid="update-app-whole"
                  onClick={() => setWhole((v) => !v)}
                  className={`flex min-h-11 w-full items-center gap-2 text-left text-[13.5px] font-medium text-ink hover:text-terracotta-strong ${FOCUS}`}
                >
                  <ChevronRight size={15} aria-hidden="true" className={`shrink-0 text-ink-3 transition-transform ${whole ? 'rotate-90' : ''}`} />
                  Everything it will run
                </button>
                {whole ? (
                  <div className="-mt-3 pb-2">
                    <SiloReviewBody r={review} c={c} forApp />
                  </div>
                ) : null}
              </div>
            </>
          ) : null}
        </div>
      ) : (
        <ol className="pt-6" role="status" data-testid="update-app-progress">
          <Step state={phase.at === 'updating' ? 'now' : 'done'} title="Update approved" />
          {phase.at === 'updating' ? null : <StartStages name={name} at={at} {...(phase.at === 'failed' ? { failed: phase.says ?? null } : {})} />}
        </ol>
      )}
    </Sheet>
  )
}

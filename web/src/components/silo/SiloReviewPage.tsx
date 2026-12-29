// SiloReviewPage.tsx — the install dialog (Silo Standard: pending →
// consequences → approve), the standard's product moment. /silo/<id>/review.
//
// Moment (docs/product.md): 2 — «What's mine to decide?». Every submission
// lands pending; the owner's click is the only activation there is. Reached
// from the Needs you row the submission lights on Home (and the project page
// of the agent that submitted it), and from the silo's own page while a
// version of it waits. Approving lands on the silo's page, now active;
// rejecting leaves the decision said in place, the row gone from Home.
//
// The page paints the server's consequences answer (installer.ts) and
// derives nothing: WHAT SILOS WILL DO is the authority — the slots rendered
// in the very words and type they will have on Home (the preview, from real
// records or from the manifest's examples, its basis said), the exact paths
// it reads, who writes, what an update loosens; WHAT THE AUTHOR SAYS comes
// after, as a quote — set apart, attributed, never acted on. Changing the
// producer binding re-asks the server, which re-derives requirements and the
// proposed automation for that binding. Nothing here knows a silo by name.
// The reading itself and its state are SiloReview.tsx's.
import { useState } from 'react'
import { useStore } from '../../store'
import { goBackTo, routeOf } from '../../lib/router'
import { Fact, PageHeader } from '../PageHeader'
import { siloCrumb, SiloSeal, silosCrumb } from './SiloPage'
import { api } from '../../lib/api'
import { actionWord, dialogTitle, submittedWords } from '../../lib/silo-install'
import { relTime } from '../../lib/rel-time'
import { SiloReviewBody, useSiloReview } from './SiloReview'

export function SiloReviewPage({ siloId }: { siloId: string }) {
  const changePage = useStore((s) => s.changePage)
  const loadSilos = useStore((s) => s.loadSilos)
  const nowTick = useStore((s) => s.nowTick)
  // the crumb's name before the submission has answered (a pending silo has none yet)
  const siloLabel = useStore((s) => s.silos.find((x) => x.id === siloId)?.name ?? siloId)

  const review = useSiloReview(siloId)
  const { c, missing, error, setError, chosen, automation, blockers } = review
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [rejected, setRejected] = useState<{ name: string; reason: string | null; told: string | null } | null>(null)

  async function approve(): Promise<void> {
    setBusy(true)
    try {
      if (!(await review.approve())) return
      await loadSilos()
      // the dialog is done: back to the silo's page if that is where it was
      // opened from, else the page REPLACES the spent dialog (Back never
      // returns to an empty review)
      goBackTo(routeOf({ page: { kind: 'silo', id: siloId } }), () => changePage({ kind: 'silo', id: siloId }))
    } finally {
      setBusy(false)
    }
  }

  async function reject(): Promise<void> {
    if (!c) return
    setBusy(true)
    try {
      const r = await api.silos.reject(siloId, reason.trim() === '' ? null : reason.trim())
      setRejected({
        name: `${c.name ?? c.id}${c.version.to ? ` ${c.version.to}` : ''}`,
        reason: r.reason,
        told: c.submittedBy === 'owner' ? null : c.submittedBy,
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const auto = c?.derived.proposedAutomation ?? null
  const verb = c ? actionWord(c.kind) : 'Install'

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <PageHeader
        testId="silo-review-header"
        crumbs={[silosCrumb(changePage), siloCrumb(changePage, siloId, c?.name ?? siloLabel)]}
        seal={<SiloSeal />}
        // the question the dialog asks is its title; its answer, once given
        title={rejected ? 'Not installed' : missing ? 'Nothing waits for you' : c ? dialogTitle(c) : <span className="text-ink-3">Reading…</span>}
        facts={
          c && !rejected ? (
            <>
              <Fact className="text-terracotta-strong">waiting for you</Fact>
              <Fact truncate>
                <span className="min-w-0 truncate">{submittedWords(c)}</span>
              </Fact>
              {c.at ? <Fact>{relTime(Date.parse(c.at), nowTick)}</Fact> : null}
            </>
          ) : null
        }
      />
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-[56rem] px-4 pb-6 pt-1 sm:px-5">
          {rejected ? (
            <div className="mt-5 max-w-[62ch]" data-testid="silo-review-rejected">
              <p className="text-[14px] text-ink">
                You rejected {rejected.name}. Nothing of it was installed
                {rejected.told ? (
                  <>
                    ; {rejected.told} was told{rejected.reason ? <> — «{rejected.reason}»</> : null}
                  </>
                ) : null}
                .
              </p>
              <button
                type="button"
                onClick={() => {
                  changePage(null)
                  useStore.setState({ mobileView: 'chat' })
                }}
                className="mt-4 font-mono text-[11.5px] text-ink-2 underline-offset-2 hover:text-terracotta-strong hover:underline"
              >
                ‹ Home
              </button>
            </div>
          ) : missing ? (
            <div className="mt-5 max-w-[62ch]">
              <p className="text-[14px] text-ink">
                Nothing of <span className="font-mono">{siloId}</span> waits for your approval — it was decided already, or never submitted.
              </p>
              <button
                type="button"
                onClick={() => changePage({ kind: 'silo', id: siloId })}
                className="mt-3 font-mono text-[11.5px] text-ink-2 underline-offset-2 hover:text-terracotta-strong hover:underline"
              >
                the silo’s page ›
              </button>
            </div>
          ) : c ? (
            <>
              {error ? (
                <div role="alert" className="mt-4 rounded-lg border border-terracotta/40 bg-terracotta-soft px-3 py-2 text-[12.5px] text-ink">
                  {error}
                </div>
              ) : null}

              <SiloReviewBody r={review} c={c} />
            </>
          ) : error ? (
            <div role="alert" className="mt-4 text-[13px] text-terracotta-strong">
              {error}
            </div>
          ) : null}
        </div>

        {/* the decision — sticky at the foot, its blockers said in words */}
        {c && !rejected && !missing ? (
          <div className="sticky bottom-0 border-t border-line bg-canvas/95 backdrop-blur-sm" style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
            <div className="max-w-[56rem] px-4 py-3 sm:px-5">
              {rejecting ? (
                <div className="flex flex-col gap-2">
                  <label className="text-[12.5px] text-ink-2" htmlFor="silo-reject-reason">
                    Why not? <span className="text-ink-3">(optional{c.submittedBy !== 'owner' ? ` — ${c.submittedBy} is told` : ''})</span>
                  </label>
                  <textarea
                    id="silo-reject-reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    rows={2}
                    maxLength={500}
                    className="w-full max-w-[62ch] resize-none rounded-lg border border-line bg-panel px-3 py-2 text-[13px] text-ink outline-none focus:border-terracotta/60"
                  />
                  <div className="flex items-center gap-4">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void reject()}
                      className="rounded-full border border-line px-3.5 py-1 text-[12.5px] font-medium text-ink hover:border-terracotta hover:text-terracotta-strong disabled:opacity-50"
                    >
                      Reject {c.name ?? c.id}
                    </button>
                    <button type="button" onClick={() => setRejecting(false)} className="text-[12px] text-ink-2 hover:text-ink">
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <button
                    type="button"
                    disabled={busy || blockers.length > 0 || chosen === null}
                    onClick={() => void approve()}
                    className="rounded-full bg-terracotta-strong px-4 py-1.5 text-[13px] font-medium text-on-terracotta hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {verb} {c.name ?? c.id}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRejecting(true)}
                    className="text-[12.5px] text-ink-2 underline-offset-2 hover:text-terracotta-strong hover:underline"
                  >
                    Reject…
                  </button>
                  {blockers.length > 0 ? (
                    <p className="w-full text-[12px] text-ink-2 sm:w-auto sm:flex-1" data-testid="silo-review-blockers">
                      Not yet: {blockers.join('; ')}
                    </p>
                  ) : automation && auto ? (
                    <p className="w-full font-mono text-[11px] text-ink-3 sm:w-auto sm:flex-1">with its automation, {auto.says}</p>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}

// AppStages.tsx — an app being started, as the kernel says it goes: fetching
// its release, starting it, waiting for it to answer. The stage is the
// instance record's own (`stage`), the bytes too when the kernel knows them —
// nothing here is estimated. Drawn by the sheet that adds an app and the one
// that updates it.
import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { api } from '../lib/api'
import type { SiloRecordDetail } from '../lib/types'

const FOLLOW_MS = 1200

export interface Progress {
  stage?: string
  done?: number
  total?: number
}

const field = (d: SiloRecordDetail, name: string): unknown => d.fields.find((f) => f.name === name)?.value ?? d.extra[name]
const num = (v: unknown): number | undefined =>
  typeof v === 'number' ? v : typeof v === 'string' && v !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined
export const whyOf = (d: SiloRecordDetail): string | null => {
  const v = field(d, 'why')
  return typeof v === 'string' && v !== '' ? v : null
}
// a failure as a person reads it: the plain cause, and the program's own
// words apart from it (the kernel joins them: «… — its output ended with: …»)
export function causeOf(why: string): { cause: string; output: string | null } {
  const [cause, ...rest] = why.split(' — its output ended with: ')
  return { cause: cause!, output: rest.length > 0 ? rest.join(' — ').split(' ⏎ ').join('\n') : null }
}
// the cause in the open, what the program said folded under it
export function Failure({ why, testId, className }: { why: string; testId: string; className: string }) {
  const { cause, output } = causeOf(why)
  return (
    <div className={className}>
      <p data-testid={testId} className="text-pretty break-words">
        {cause}
      </p>
      {output !== null ? (
        <details className="mt-1 text-[12.5px] text-ink-3">
          <summary className="cursor-pointer rounded-sm">What the program said</summary>
          <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-line bg-panel px-3 py-2 font-mono text-[11px] text-ink-2">
            {output}
          </pre>
        </details>
      ) : null}
    </div>
  )
}
export function progressOf(d: SiloRecordDetail): Progress {
  const stage = field(d, 'stage')
  const done = num(field(d, 'stageDone'))
  const total = num(field(d, 'stageTotal'))
  return { ...(typeof stage === 'string' ? { stage } : {}), ...(done !== undefined && total !== undefined && total > 0 ? { done, total } : {}) }
}

// Reads an instance's record until it runs, or says it will not. `key` null:
// nothing is followed.
export function useFollowStart(silo: string, key: string | null, onRunning: () => Promise<void> | void, onFailed: (says: string | null) => void): Progress {
  const [at, setAt] = useState<Progress>({})
  useEffect(() => {
    if (key === null) return
    let live = true
    let timer: ReturnType<typeof setTimeout>
    const look = async (): Promise<void> => {
      try {
        const d = await api.silos.record(silo, key)
        if (!live) return
        const state = d.record.state
        if (state === 'running') {
          await onRunning()
          return
        }
        if (state === 'failed' || state === 'stopped') {
          onFailed(whyOf(d))
          return
        }
        setAt(progressOf(d))
      } catch {
        /* Silos did not answer this once: asked again */
      }
      if (live)
        timer = setTimeout(() => {
          void look()
        }, FOLLOW_MS)
    }
    void look()
    return () => {
      live = false
      clearTimeout(timer)
    }
    // the callbacks are read as they were when following began
  }, [silo, key]) // eslint-disable-line react-hooks/exhaustive-deps
  return at
}

export function Step({ state, title, children }: { state: 'done' | 'now' | 'next' | 'failed'; title: string; children?: React.ReactNode }) {
  return (
    <li className="flex gap-3.5 pb-5" data-state={state}>
      <span aria-hidden="true" className="mt-[3px] flex h-[18px] w-[18px] shrink-0 items-center justify-center">
        {state === 'done' ? (
          <Check size={16} strokeWidth={2.25} className="text-[var(--health-green)]" />
        ) : (
          <span
            className={`h-[9px] w-[9px] rounded-full ${state === 'now' ? 'bg-terracotta motion-safe:animate-pulse' : state === 'failed' ? 'bg-[var(--health-red)]' : 'border border-ink/30'}`}
          />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className={`text-[15px] leading-6 ${state === 'next' ? 'text-ink-3' : 'text-ink'}`}>{title}</p>
        {children}
      </div>
    </li>
  )
}

const mb = (bytes: number): string => `${Math.round(bytes / 1_000_000)} MB`
const FETCHING = ['download', 'install']

// The stages of a start, as <li>s: the one under way says how long it has
// been (from `since`, when a page knows when it began) and, when the kernel knows it, how much of the release it has. A
// release already here is fetched by nobody, so that stage is listed only
// once the kernel said it — nothing is ticked that did not happen.
export function StartStages({ name, at, failed, since: began }: { name: string; at: Progress; failed?: string | null; since?: number }) {
  const [since] = useState(() => began ?? Date.now())
  const [now, setNow] = useState(() => Date.now())
  const broken = failed !== undefined
  useEffect(() => {
    if (broken) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [broken])
  const s = Math.max(0, Math.floor((now - since) / 1000))
  const fetching = FETCHING.includes(at.stage ?? '')
  const [fetched, setFetched] = useState(false)
  if (fetching && !fetched) setFetched(true)
  // nothing said yet (or a target that says no stages): one line for all of it
  const first =
    at.stage === 'download'
      ? `Downloading ${name}`
      : at.stage === 'install'
        ? `Downloading and installing ${name}`
        : fetched
          ? `${name} downloaded`
          : `Preparing ${name}`
  const titles = [...(fetched || fetching || at.stage === undefined ? [first] : []), `Starting ${name}`, `Waiting for ${name} to answer`]
  const rank = fetching || at.stage === undefined ? 0 : titles.length - (at.stage === 'health' ? 1 : 2)
  return (
    <>
      {titles.map((title, i) => (
        <Step key={title} state={i < rank ? 'done' : i > rank ? 'next' : broken ? 'failed' : 'now'} title={title}>
          {i !== rank ? null : broken ? (
            failed ? (
              <Failure why={failed} testId="add-app-says" className="mt-0.5 max-w-[56ch] text-[13px] leading-snug text-ink-2" />
            ) : null
          ) : (
            <div data-testid="app-stage" data-stage={at.stage ?? ''}>
              {at.done !== undefined && at.total !== undefined && i === rank && fetching ? (
                <div
                  role="progressbar"
                  aria-label={title}
                  aria-valuemin={0}
                  aria-valuemax={at.total}
                  aria-valuenow={at.done}
                  className="mt-1.5 h-1 max-w-[18rem] overflow-hidden rounded-full bg-ink/10"
                >
                  <div className="h-full rounded-full bg-terracotta motion-safe:transition-[width]" style={{ width: `${(at.done / at.total) * 100}%` }} />
                </div>
              ) : null}
              <p className="mt-0.5 text-[13px] leading-snug tabular-nums text-ink-2">
                {at.done !== undefined && at.total !== undefined && i === rank && fetching ? (
                  <span>
                    {mb(at.done)} of {mb(at.total)} ·{' '}
                  </span>
                ) : null}
                <span aria-hidden="true" className="text-ink-3">
                  {s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`} so far
                </span>
              </p>
            </div>
          )}
        </Step>
      ))}
    </>
  )
}

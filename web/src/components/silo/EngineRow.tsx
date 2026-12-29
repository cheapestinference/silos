// EngineRow.tsx — one engine an app starts and what it runs on: the one
// control for it, drawn in the app's panel (AppPanel, from the rail) and on
// its page («Runs on», SiloRecordPage). The moment: «this app is on the wrong
// account» — seen and changed in place, for the next agent it starts.
//
// Every account and provider that can be given is listed with what choosing
// it means: a login that needs signing in again, a key the app will read.
// The list opens in place, and moving through it chooses nothing (a pick may
// hand a key): only a click or Enter does. A provider with models also says
// which one is its main one.
import { useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import type { InstanceEngine } from '../../lib/api'
import { claudeAccountOf, needsSignIn } from '../../lib/add-app'
import { ClaudeSignIn } from '../ClaudeSignIn'
import { useStore } from '../../store'

type Option = InstanceEngine['options'][number]
const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-terracotta'
const FIELD = `min-h-9 w-full rounded-lg border border-line bg-surface px-2.5 text-[13px] text-ink hover:border-ink-3 aria-busy:opacity-60 max-md:min-h-11 ${FOCUS}`

function Note({ o }: { o: Option }) {
  if (o.login === 'signed-out')
    return (
      <span className="flex shrink-0 items-center gap-1.5 text-[12px] font-medium text-ink">
        <span aria-hidden="true" className="h-[7px] w-[7px] rounded-full bg-[var(--health-amber)]" />
        needs sign-in
      </span>
    )
  if (o.login === 'ok') return <span className="shrink-0 text-[12px] text-ink-3">signed in</span>
  return o.handsKey ? (
    <span className="shrink-0 text-[12px] text-ink-3">{o.models ? `${o.models.length} ${o.models.length === 1 ? 'model' : 'models'}, ` : ''}hands its key</span>
  ) : null
}

export function EngineRow({
  e,
  onPick,
  onSignedIn,
}: {
  e: InstanceEngine
  onPick: (account: string | null, model?: string) => Promise<void>
  onSignedIn?: () => void
}) {
  const changePage = useStore((s) => s.changePage)
  // the account being signed in to, right here: a detour never loses the page
  // or the sheet this row is on
  const [signing, setSigning] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const field = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const on = e.runsOn[0]
  const chosen = e.options.find((o) => o.id === on?.account)
  // the login that is missing: the chosen one's, or — with nothing chosen and
  // none standing — the one that would be
  const out = chosen?.login === 'signed-out' ? chosen : !on && needsSignIn(e) ? e.options.find((o) => o.login === 'signed-out') : undefined
  const signIn = (): void => {
    const account = out ? claudeAccountOf(out.id) : null
    if (account === null) changePage({ kind: 'settings', tab: 'accounts' })
    else setSigning(account)
  }
  const pick = async (account: string | null, model?: string): Promise<void> => {
    if (model === undefined) {
      setOpen(false)
      field.current?.focus()
    }
    if (busy || (account === (on?.account ?? null) && model === undefined)) return
    setBusy(true)
    try {
      await onPick(account, model)
    } finally {
      setBusy(false)
    }
  }
  const keys = (ev: KeyboardEvent): void => {
    if (ev.key === 'Escape' && open) {
      ev.preventDefault()
      ev.stopPropagation()
      setOpen(false)
      field.current?.focus()
      return
    }
    if (!open || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(ev.key)) return
    ev.preventDefault()
    const rows = [...(list.current?.querySelectorAll('button') ?? [])]
    const at = rows.indexOf(document.activeElement as HTMLButtonElement)
    const to = ev.key === 'Home' ? 0 : ev.key === 'End' ? rows.length - 1 : Math.min(rows.length - 1, Math.max(0, at + (ev.key === 'ArrowDown' ? 1 : -1)))
    rows[to]?.focus()
  }
  const row = (o: Option | null) => {
    const its = (o?.id ?? null) === (on?.account ?? null)
    return (
      <li key={o?.id ?? ''}>
        <button
          type="button"
          aria-current={its || undefined}
          data-testid={`engine-option-${o?.id ?? 'none'}`}
          onClick={() => void pick(o?.id ?? null)}
          className={`flex min-h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] text-ink hover:bg-ink/[0.05] max-md:min-h-11 ${FOCUS}`}
        >
          <Check size={13} aria-hidden="true" className={`shrink-0 ${its ? 'text-terracotta-strong' : 'invisible'}`} />
          <span className="min-w-0 flex-1 truncate">{o?.label ?? 'A login of its own'}</span>
          {o ? <Note o={o} /> : null}
        </button>
      </li>
    )
  }
  return (
    <div data-testid={`engine-row-${e.engine}`}>
      <p className="text-[13px] font-medium text-ink">{e.label}</p>
      {!e.installed ? (
        <p className="mt-0.5 text-[12.5px] text-ink-2">Not installed on this machine: the app starts without it.</p>
      ) : e.options.length === 0 ? (
        <p className="mt-0.5 text-[12.5px] text-ink-2">Signs in inside the app, with a login of its own.</p>
      ) : (
        <div onKeyDown={keys}>
          <button
            ref={field}
            type="button"
            aria-busy={busy}
            aria-expanded={open}
            aria-label={`${e.label} runs on: ${on?.label ?? 'a login of its own'}`}
            data-testid={`engine-account-${e.engine}`}
            onClick={() => setOpen((v) => !v)}
            className={`mt-1.5 flex items-center gap-2 text-left ${FIELD}`}
          >
            <span className="min-w-0 flex-1 truncate">{on?.label ?? 'A login of its own'}</span>
            {chosen ? <Note o={chosen} /> : null}
            <ChevronDown size={14} aria-hidden="true" className={`shrink-0 text-ink-3 ${open ? 'rotate-180' : ''}`} />
          </button>
          {open ? (
            <ul ref={list} aria-label={`What ${e.label} runs on`} className="mt-1 rounded-lg border border-line bg-canvas p-1">
              {e.options.map(row)}
              {row(null)}
            </ul>
          ) : null}
          {out ? (
            <p className="mt-1.5 text-pretty text-[12.5px] leading-snug text-ink-2" data-testid={`engine-signin-${e.engine}`}>
              {chosen ? 'Its agents cannot start until you sign in again.' : `Silos has no ${e.label} account signed in; every app can use one once it is.`}{' '}
              {signing === null ? (
                <button type="button" onClick={signIn} className={`rounded-sm font-medium text-terracotta-strong hover:underline ${FOCUS}`}>
                  Sign in
                </button>
              ) : null}
            </p>
          ) : null}
          {signing !== null ? (
            <div className="mt-2">
              <ClaudeSignIn
                account={signing}
                onSignedIn={() => {
                  setSigning(null)
                  onSignedIn?.()
                }}
                onCancel={() => setSigning(null)}
              />
            </div>
          ) : null}
          {chosen?.models ? (
            <label className="mt-2 grid grid-cols-[3.5rem_minmax(0,1fr)] items-center text-[13px] text-ink-2">
              Model
              <span className="relative">
                <select
                  value={on?.model}
                  aria-busy={busy}
                  data-testid={`engine-model-${e.engine}`}
                  onChange={(ev) => void pick(chosen.id, ev.target.value)}
                  className={`appearance-none pr-8 ${FIELD}`}
                >
                  {chosen.models.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
                <ChevronDown size={14} aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
              </span>
            </label>
          ) : null}
          {out ? null : (
            <p className="mt-1.5 text-pretty text-[12px] leading-snug text-ink-3">
              {!on
                ? 'It signs in inside the app until you pick one of yours.'
                : chosen?.models
                  ? 'The app’s own model menu runs on this model, unless it asks for an exact model id. The provider bills it.'
                  : chosen?.handsKey
                    ? 'The app can read its key, and the provider bills what it runs.'
                    : 'What it runs uses this account’s subscription, from the next agent it starts.'}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

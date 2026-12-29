// People.tsx — Settings › People: who else may sign in to this Silos (server
// routes/people.ts). The moment it serves: «What runs here, and on what?» —
// who reaches it. No email is sent: the invitation is the address, copied and
// handed over. Only the owner changes the list; an added person reads it.
import { useStore } from '../../store'
import { useState, type FormEvent } from 'react'
import { api } from '../../lib/api'
import { usePeople } from '../../hooks/usePeople'
import { ConfirmButton } from '../ConfirmButton'
import { Page, QUIET_BTN, Section } from './primitives'

function Who({ email, note, action }: { email: string; note: string; action?: React.ReactNode }) {
  return (
    <li className="flex items-center gap-3 border-t border-line py-2.5 first:border-t-0">
      <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sidebar text-xs font-medium text-ink-2">
        {email.slice(0, 1).toUpperCase()}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block break-all text-sm text-ink">{email}</span>
        <span className="block text-xs text-ink-3">{note}</span>
      </span>
      {action}
    </li>
  )
}

const day = (iso: string): string => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })
}

// the «invitation»: the address a person opens
function Handover({ address }: { address: string }) {
  const [copied, setCopied] = useState(false)
  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(address)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      /* the address is on screen */
    }
  }
  return (
    <div className="mt-6 rounded-xl border border-line bg-panel px-4 py-3" data-testid="people-link">
      <p className="text-[13px] leading-relaxed text-ink-2">
        Silos sends no email. Hand them this address; they sign in there with the account of the email you added.
      </p>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <span className="min-w-0 break-all font-mono text-[13px] text-ink">{address}</span>
        <button type="button" onClick={() => void copy()} className={QUIET_BTN} aria-live="polite">
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </div>
    </div>
  )
}

export function PeopleTab() {
  const { view, error: loadError, set } = usePeople()
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function change(what: () => ReturnType<typeof api.people.list>): Promise<boolean> {
    setBusy(true)
    setError(null)
    try {
      set(await what())
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      return false
    } finally {
      setBusy(false)
    }
  }
  async function add(e: FormEvent): Promise<void> {
    e.preventDefault()
    if (await change(() => api.people.add(draft.trim()))) setDraft('')
  }

  const off = view !== null && !view.remoteSignIn
  return (
    <Page>
      <Section title="People" description="Who can sign in to this Silos from another machine, besides opening it here.">
        <p className="mb-5 border-l-2 border-terracotta pl-3 text-[13.5px] leading-relaxed text-ink">
          Whoever you add can open your apps, and an app gives a terminal on this machine — add only people you would hand this machine to.
        </p>
        {view === null ? (
          <p className="text-[13px] text-ink-3">{loadError ?? 'Loading…'}</p>
        ) : (
          <>
            {off ? (
              <p data-testid="people-off" className="mb-4 text-[13px] leading-relaxed">
                People reach a Silos through remote sign-in, and it is off here.{' '}
                <button
                  type="button"
                  onClick={() => useStore.getState().changePage({ kind: 'settings', tab: 'access' })}
                  className="rounded-sm text-terracotta-strong underline-offset-2 hover:underline"
                >
                  How to turn it on
                </button>
              </p>
            ) : null}
            <ul>
              {view.owners.map((email) => (
                <Who key={email} email={email} note="Owner" />
              ))}
              {view.people.map((p) => (
                <Who
                  key={p.email}
                  email={p.email}
                  note={day(p.addedAt) ? `Added ${day(p.addedAt)}` : 'Added'}
                  action={
                    view.mayManage ? (
                      <ConfirmButton
                        ariaLabel={`Remove ${p.email}`}
                        confirmLabel="Remove?"
                        disabled={busy}
                        onConfirm={() => void change(() => api.people.remove(p.email))}
                        className={QUIET_BTN}
                        armedClassName={`${QUIET_BTN} border-terracotta text-terracotta-strong`}
                      >
                        Remove
                      </ConfirmButton>
                    ) : null
                  }
                />
              ))}
            </ul>
            {view.people.length === 0 && !off ? (
              <p className="border-t border-line py-2.5 text-[13px] text-ink-3">
                {view.owners.length === 0 ? 'Nobody has claimed this Silos yet: claim it by signing in before adding people.' : 'Nobody else yet.'}
              </p>
            ) : null}
            {view.mayManage ? (
              <form onSubmit={(e) => void add(e)} className="mt-3 flex flex-wrap items-center gap-2">
                <label htmlFor="people-email" className="sr-only">
                  Their email address
                </label>
                <input
                  id="people-email"
                  type="email"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  disabled={off || busy}
                  placeholder="name@example.com"
                  autoComplete="off"
                  spellCheck={false}
                  className="min-w-0 flex-1 rounded-md border border-line bg-panel px-2.5 py-1.5 text-[13px] text-ink outline-none focus:border-ink-2 disabled:opacity-50"
                />
                <button type="submit" disabled={off || busy || draft.trim() === ''} className={QUIET_BTN}>
                  Add person
                </button>
              </form>
            ) : (
              <p className="mt-3 text-[13px] text-ink-3">Only the owner adds or removes people.</p>
            )}
            {error ? (
              <p role="alert" className="mt-2 text-xs text-terracotta">
                {error}
              </p>
            ) : null}
            {!off && view.address ? <Handover address={view.address} /> : null}
          </>
        )}
      </Section>
    </Page>
  )
}

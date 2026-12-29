// AppFacts.tsx — what an app was given, one line each, as Home's shelf and
// the app's panel both draw it: the model providers, the secrets by name, who
// reaches it. Read-only, from GET /api/apps; labels only.
import type { ReactNode } from 'react'
import { useStore } from '../store'
import type { AppGiven } from '../lib/api'
import { ReachedBy } from './ReachedBy'
import { givenProviders } from '../lib/apps'

export const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta'
export const LINK = `rounded-sm text-terracotta-strong hover:underline ${FOCUS}`
export const STATE_DOT: Record<string, string> = {
  running: 'bg-[var(--health-green)]',
  failed: 'bg-[var(--health-red)]',
  unhealthy: 'bg-[var(--health-amber)]',
}

// a login the owner lent · a provider's key · nothing of the owner's
const TAG = {
  login: 'bg-[var(--scope-global-soft)] text-[var(--scope-global)]',
  key: 'bg-[var(--scope-auto-soft)] text-[var(--scope-auto)]',
  none: 'border border-dashed border-ink/25 text-ink-3',
}
export function Tag({ of, children }: { of: keyof typeof TAG; children: ReactNode }) {
  return <span className={`inline-block max-w-full break-words rounded-md px-2 py-px align-bottom text-[12px] leading-5 ${TAG[of]}`}>{children}</span>
}

// an app's state as a dot, everywhere the same
export function StateDot({ state, small = false }: { state: string; small?: boolean }) {
  return <span aria-hidden="true" className={`${small ? 'h-[5px] w-[5px]' : 'h-[7px] w-[7px]'} shrink-0 rounded-full ${STATE_DOT[state] ?? 'bg-ink/25'}`} />
}

export function Given({ what, children }: { what: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-baseline border-t border-line py-[7px] text-[13px] leading-5">
      <dt className="text-ink-3">{what}</dt>
      <dd className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-1 text-ink">{children}</dd>
    </div>
  )
}

export function AppFacts({ a }: { a: AppGiven }) {
  const changePage = useStore((s) => s.changePage)
  const providers = useStore((s) => s.providers)
  return (
    <>
      {a.providers !== null ? (
        <Given what="Models">
          {a.providers.length > 0 ? (
            givenProviders(a.providers, providers).map((p) => (
              <Tag key={p.label} of="key">
                {p.label}
                {p.models > 0 ? `, ${p.models} ${p.models === 1 ? 'model' : 'models'}` : ''}
              </Tag>
            ))
          ) : (
            <>
              <Tag of="none">none of yours yet</Tag>
              <button type="button" onClick={() => changePage({ kind: 'settings', tab: 'accounts' })} className={LINK}>
                Add a provider
              </button>
            </>
          )}
        </Given>
      ) : null}
      {a.secrets.length > 0 ? (
        <Given what="Secrets">
          {a.secrets.map((s) => (
            <span key={s.name} className="min-w-0 break-all">
              <span className={`font-mono text-[12px] ${s.held ? '' : 'text-ink-3'}`}>{s.name}</span>
              {s.held ? null : <span className="text-ink-3"> not in the Vault</span>}
            </span>
          ))}
        </Given>
      ) : null}
      {a.reach !== null ? (
        <Given what="Reached by">
          {a.reach === 'app' ? <span className="font-medium text-amber-700 dark:text-amber-400">anyone with its address</span> : <ReachedBy />}
        </Given>
      ) : null}
    </>
  )
}

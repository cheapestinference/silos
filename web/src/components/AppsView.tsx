// AppsView.tsx — Map › Apps: the apps Silos runs on this machine and what
// each was given (the account an engine runs on, the model providers, the
// secrets, who reaches it), beside the accounts and providers the owner holds
// and who uses each. Read-only: every line is changed in its own house — the
// app's page, Settings › Accounts & providers — and each name is the door.
// Labels only: no key, no secret value ever reaches this page.
import { ReachedBy } from './ReachedBy'
import { useStore } from '../store'
import { useAppsGiven } from '../hooks/useAppsGiven'
import type { AppGiven } from '../lib/api'
import { itsPageOf, opens, stateWords, worksOn, listed } from '../lib/apps'
import { openConsole } from '../lib/router'

function Row({ what, children }: { what: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[9.5rem_1fr] gap-x-4 py-1 text-[13px]">
      <dt className="text-ink-3">{what}</dt>
      <dd className="min-w-0 text-ink-2">{children}</dd>
    </div>
  )
}

function App({ a }: { a: AppGiven }) {
  const changePage = useStore((s) => s.changePage)
  const live = a.state === 'running'
  const works = worksOn(a)
  const nothing = a.engines.length === 0 && a.providers === null && a.secrets.length === 0 && a.reach === null
  return (
    <li className="border-t border-line py-4 first:border-t-0" data-testid={`apps-app-${a.id}`}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <button type="button" className="text-[15px] font-medium text-ink hover:text-terracotta-strong" onClick={() => changePage(itsPageOf(a))}>
          {a.name}
        </button>
        <span className={`text-[12.5px] ${live ? 'text-ink-2' : 'text-ink-3'}`}>
          {stateWords(a)} on {a.where}
        </span>
        {opens(a) ? (
          <button
            type="button"
            className="ml-auto text-[12.5px] text-terracotta hover:underline"
            onClick={() => (a.part ? openConsole() : changePage({ kind: 'app', silo: a.silo, app: a.app }))}
          >
            Open
          </button>
        ) : null}
      </div>
      <dl className="mt-1.5">
        {a.engines.map((e) => (
          <Row key={e.engine} what={e.label}>
            {!e.installed ? (
              'not installed on this machine'
            ) : e.runsOn.length > 0 ? (
              <span className="text-ink">
                {e.runsOn
                  .map((o) => `${o.label}${o.model !== undefined ? `, ${o.model}` : ''}${o.login === 'signed-out' ? ' (needs sign-in)' : ''}`)
                  .join(', then ')}
              </span>
            ) : (
              `no account of yours — it signs in inside ${a.name}`
            )}
          </Row>
        ))}
        {a.providers !== null ? (
          <Row what="Model providers">
            {a.providers.length > 0 ? <span className="text-ink">{a.providers.join(', ')}</span> : 'none held yet — add one in Settings › Accounts & providers'}
          </Row>
        ) : null}
        {a.secrets.length > 0 ? (
          <Row what="Secrets">
            {a.secrets.map((s, i) => (
              <span key={s.name}>
                {i > 0 ? ', ' : ''}
                <span className={`font-mono text-[12px] ${s.held ? 'text-ink' : ''}`}>{s.name}</span>
                {s.held ? '' : ' (not in the Vault)'}
              </span>
            ))}
          </Row>
        ) : null}
        {works !== null ? (
          <Row what="Works on">
            <span className="break-words text-ink">{works}</span>
          </Row>
        ) : null}
        {a.reach !== null ? (
          <Row what="Reached by">
            {a.reach === 'app' ? `anyone with its address — ${a.name}'s own sign-in in front` : <ReachedBy after=", signed in to Silos" />}
          </Row>
        ) : null}
        {nothing ? <Row what="Given">nothing of yours</Row> : null}
      </dl>
    </li>
  )
}

export function AppsView() {
  const changePage = useStore((s) => s.changePage)
  const { data, error } = useAppsGiven()
  return (
    <div className="flex-1 overflow-y-auto" data-testid="apps-view">
      <div className="max-w-[46rem] px-5 pb-12 pt-5 sm:px-8">
        {error ? (
          <p role="alert" className="text-[13px] text-terracotta-strong">
            {error}
          </p>
        ) : data === null ? (
          <p className="text-[13px] text-ink-3">Reading…</p>
        ) : (
          <>
            {listed(data.apps).length === 0 ? (
              <p className="text-[13px] text-ink-2">
                No app is installed.{' '}
                <button type="button" className="text-terracotta hover:underline" onClick={() => changePage({ kind: 'add' })}>
                  Add an app
                </button>
              </p>
            ) : (
              <ul>
                {listed(data.apps).map((a) => (
                  <App key={a.id} a={a} />
                ))}
              </ul>
            )}
            <h3 className="mt-8 text-[13px] font-medium text-ink">Accounts and providers</h3>
            <p className="mt-0.5 text-[12.5px] text-ink-3">
              What you hold, and who runs on each.{' '}
              <button type="button" className="text-terracotta hover:underline" onClick={() => changePage({ kind: 'settings', tab: 'accounts' })}>
                Add or change one
              </button>
            </p>
            <ul className="mt-2">
              {data.accounts.map((p) => {
                const users = [...p.apps, ...p.agents]
                return (
                  <li
                    key={p.id}
                    className="grid grid-cols-[14rem_1fr] gap-x-4 border-t border-line py-1.5 text-[13px] first:border-t-0"
                    data-testid={`apps-account-${p.id}`}
                  >
                    <span className="min-w-0 truncate text-ink">{p.label}</span>
                    <span className={users.length > 0 ? 'text-ink-2' : 'text-ink-3'}>{users.length > 0 ? users.join(', ') : 'nobody by default'}</span>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </div>
    </div>
  )
}

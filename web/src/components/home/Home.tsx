// Home.tsx — '/' (docs/product.md, moment 0: «What runs here, and on what?»).
// The stack and nothing else, top to bottom:
//
//   server   where people open it, the Silos version (with the door to the
//            update when one waits) and who reaches it
//   title    how many apps run here
//   apps     one wide row each (Berth): name, state and version; what it was
//            given; what it asks of the owner and its one action
//   adds     what Silos puts around each app, piece by piece (Adds.tsx)
//   add      the apps you can add, quieter, and the door to the Add page
//   shared   one table of what the apps share — subscriptions, model
//            providers, secrets, projects, machines, people —, who uses each
//            and the door to where it is managed
//
// Nothing of the Console is here — not its row, its agents or its work: the
// rail opens it. A thing is
// changed in its own house; labels only — no key and no secret value reaches
// this page. A figure that can't be read is left out, never guessed.
import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { useStore } from '../../store'
import { api, type AppGiven, type AppsGiven } from '../../lib/api'
import type { SilosUpdate } from '../../lib/types'
import { byApp, headline, heldByKind, listed, newerWords, opens, removed, stageWords, stateWord, worksOn, type Held } from '../../lib/apps'
import { appsOnOffer } from '../../lib/add-app'
import { useAppsGiven } from '../../hooks/useAppsGiven'
import { useMachinesCurrent } from '../../hooks/useMachinesCurrent'
import { useOtherPeople, usePeople } from '../../hooks/usePeople'
import { AppUpdate } from '../AppUpdate'
import { AppFacts, FOCUS, Given, LINK, StateDot, Tag } from '../AppFacts'
import { OfferRow, OPEN_BTN, QUIET_BTN, RemovedRow } from '../AppOffer'
import { Berth } from '../Berth'
import { ReachedBy } from '../ReachedBy'
import { Adds } from './Adds'

// a berth's facts are one block, not a ruled table
const FACTS = '[&>div]:border-0 [&>div]:py-[3px]'
const PANEL = 'divide-y divide-line rounded-2xl border border-line bg-veil-light dark:bg-panel'
// states with something to read about on the app's page
const WENT_WRONG: ReadonlySet<string> = new Set(['failed', 'unhealthy', 'stopped'])
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`
// «a, b and 3 more»
const few = (names: readonly string[], most = 3): string =>
  names.length <= most ? names.join(', ') : `${names.slice(0, most).join(', ')} and ${names.length - most} more`

function State({ state, children }: { state: string; children: ReactNode }) {
  // the dot stays beside its words, however long they get
  return (
    <span className="flex min-w-0 items-baseline gap-1.5">
      <StateDot state={state} />
      <span className="min-w-0">{children}</span>
    </span>
  )
}

// one place of an app; `placed`: it has more than one, so the row says which
function AppRow({ a, placed }: { a: AppGiven; placed: boolean }) {
  const changePage = useStore((s) => s.changePage)
  const [starting, setStarting] = useState(false)
  const [refused, setRefused] = useState<string | null>(null)
  const itsPage = (): void => changePage({ kind: 'silo', id: a.silo, recordKey: `platform/${a.id}` })
  async function start(): Promise<void> {
    setStarting(true)
    setRefused(null)
    try {
      await api.silos.kernelVerb(a.silo, { key: `platform/${a.id}`, name: 'start-instance' })
    } catch (e) {
      setRefused(e instanceof Error ? e.message : String(e))
    } finally {
      setStarting(false)
    }
  }
  const works = worksOn(a)
  const named = placed ? `${a.name} on ${a.where}` : a.name
  const stage = stageWords(a)
  return (
    <Berth
      testId={`shelf-app-${a.id}`}
      state={a.state}
      name={
        <button type="button" onClick={itsPage} className={`rounded-sm text-left hover:text-terracotta-strong ${FOCUS}`}>
          {a.name}
        </button>
      }
      sub={
        <>
          <State state={a.state}>{[stateWord(a), stage].filter(Boolean).join(', ')}</State>
          {placed || !a.door ? <span className="text-ink-3">on {a.where}</span> : null}
          {a.version ? <span className="text-ink-3">{a.version}</span> : null}
        </>
      }
      action={
        opens(a) ? (
          <button type="button" aria-label={`Open ${named}`} onClick={() => changePage({ kind: 'app', silo: a.silo, app: a.app })} className={OPEN_BTN}>
            Open
          </button>
        ) : a.startable ? (
          <button type="button" aria-label={`Start ${named}`} disabled={starting} onClick={() => void start()} className={`${OPEN_BTN} disabled:opacity-60`}>
            {starting ? 'Starting…' : a.state === 'failed' ? 'Try again' : 'Start'}
          </button>
        ) : (
          <button type="button" aria-label={`${named}'s page`} onClick={itsPage} className={QUIET_BTN}>
            Its page
          </button>
        )
      }
      facts={
        <dl className={FACTS}>
          {a.engines.map((e) => (
            <Given key={e.engine} what={e.label}>
              {!e.installed ? (
                <span className="text-ink-2">not installed on this machine</span>
              ) : e.runsOn.length > 0 ? (
                e.runsOn.map((o) => (
                  <Fragment key={o.account}>
                    <Tag of={o.model !== undefined ? 'key' : 'login'}>
                      {o.label}
                      {o.model !== undefined ? `, ${o.model}` : ''}
                    </Tag>
                    {o.login === 'signed-out' ? (
                      <>
                        <span>needs sign-in</span>
                        <button
                          type="button"
                          aria-label={`Sign in to ${o.label}`}
                          onClick={() => changePage({ kind: 'settings', tab: 'accounts' })}
                          className={LINK}
                        >
                          Sign in
                        </button>
                      </>
                    ) : null}
                  </Fragment>
                ))
              ) : e.canGive === false ? (
                <span className="text-ink-2">signs in inside the app</span>
              ) : (
                <>
                  <span className="text-ink-2">a login of its own</span>
                  <button type="button" aria-label={`Give ${a.name}'s ${e.label} an account`} onClick={itsPage} className={LINK}>
                    Give it an account
                  </button>
                </>
              )}
            </Given>
          ))}
          {works !== null ? (
            <Given what="Works on">
              <span className="min-w-0 break-words">{works}</span>
            </Given>
          ) : null}
          <AppFacts a={a} />
        </dl>
      }
      asks={
        a.update || a.availableVersion || refused || !opens(a) ? (
          <>
            <AppUpdate a={a} />
            {a.availableVersion ? (
              <button
                type="button"
                data-testid={`shelf-newer-${a.id}`}
                aria-label={`${a.name} ${newerWords(a.availableVersion)}: its page`}
                onClick={itsPage}
                className={`mt-2 block text-left text-[13px] font-medium md:ml-auto ${LINK}`}
              >
                {a.name} {newerWords(a.availableVersion)}
              </button>
            ) : null}
            {WENT_WRONG.has(a.state) ? (
              <button type="button" onClick={itsPage} className={`mt-1 block text-left text-[13px] md:ml-auto ${LINK}`}>
                See what happened
              </button>
            ) : null}
            {refused ? (
              <p role="alert" className="mt-1 text-[12.5px] text-terracotta-strong md:text-right">
                {refused}
              </p>
            ) : null}
          </>
        ) : null
      }
    />
  )
}

function ServerLine({ update }: { update: SilosUpdate | null }) {
  const changePage = useStore((s) => s.changePage)
  const address = usePeople().view?.address ?? null
  return (
    <p data-testid="home-server" className="flex flex-wrap items-baseline gap-x-7 gap-y-1 text-[13px] text-ink-2">
      <span className="break-all">{address ? address.replace(/^https?:\/\//, '').replace(/\/$/, '') : 'This machine'}</span>
      {update ? (
        <span>
          Silos {update.installed}
          {update.newer && update.latest ? (
            <button
              type="button"
              data-testid="home-update"
              onClick={() => changePage({ kind: 'settings', tab: 'about' })}
              className={`ml-2 font-medium ${LINK}`}
            >
              Update to {update.latest}
            </button>
          ) : null}
        </span>
      ) : null}
      <span>
        Reached by <ReachedBy after="" door />
      </span>
    </p>
  )
}

const COLS = 'grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 gap-y-1 px-4 sm:px-5 md:grid-cols-[12.5rem_minmax(0,1fr)_minmax(0,1fr)_7rem]'

function SharedRow({
  testId,
  what,
  which,
  by,
  door,
  go,
  first = true,
}: {
  testId: string
  what: string
  which: ReactNode
  by: ReactNode
  door: string
  go: () => void
  first?: boolean
}) {
  return (
    <li data-testid={testId} className={`${COLS} py-3 text-[13.5px] ${first ? 'border-t border-line' : 'md:-mt-2 md:pt-0'}`}>
      <span className={`font-medium text-ink ${first ? '' : 'max-md:hidden'}`}>{what}</span>
      <span className="min-w-0 break-words text-ink max-md:col-span-2 max-md:row-start-2">{which}</span>
      <span className="min-w-0 text-ink-2 max-md:col-span-2 max-md:row-start-3 max-md:text-[13px]">
        {by ? (
          <>
            <span className="text-ink-3 md:hidden">Used by </span>
            {by}
          </>
        ) : null}
        {by === '' ? <span className="text-ink-3 max-md:hidden">no app yet</span> : null}
      </span>
      <button
        type="button"
        aria-label={`${door}: ${what}`}
        onClick={go}
        className={`justify-self-end text-[13px] max-md:col-start-2 max-md:row-start-1 ${LINK}`}
      >
        {door}
      </button>
    </li>
  )
}

function Shared({ given }: { given: AppsGiven }) {
  const changePage = useStore((s) => s.changePage)
  const providers = useStore((s) => s.providers)
  const others = useOtherPeople()
  const [secrets, setSecrets] = useState<string[] | null>(null)
  useEffect(() => {
    let live = true
    void Promise.resolve(api.vault.list())
      .then((v) => {
        if (live && Array.isArray(v)) setSecrets(v.map((e) => e.name))
      })
      .catch(() => {
        /* left out */
      })
    return () => {
      live = false
    }
  }, [])
  const apps = listed(given.apps).filter((a) => !a.part)
  const names = (list: readonly AppGiven[]): string[] => [...new Set(list.map((a) => a.name))]
  const held = heldByKind(given.accounts)
  const projects = given.projects ?? []
  const takers = apps.filter((a) => a.takesProjects)
  // machines as they are really used: this one by the apps with a place on it,
  // each further one by the app that says it has it
  const local = apps.filter((a) => a.id.endsWith('~this-machine'))
  const machineRows = [
    ...(local.length > 0 ? [{ id: 'here', names: [local[0]!.where], by: names(local).join(', '), at: local.find((a) => a.saysMachines) ?? local[0]! }] : []),
    ...apps.filter((a) => (a.machines?.length ?? 0) > 0).map((a) => ({ id: a.id, names: a.machines!.map((m) => m.name), by: a.name, at: a })),
  ]

  // the apps it was given to
  const usersOf = (h: Held): string => [...new Set(h.apps)].join(', ') || 'no app yet'
  const toAccounts = (): void => changePage({ kind: 'settings', tab: 'accounts' })
  // an account is named with its sign-in wherever it is named
  const signedOut = (id: string): boolean => providers.some((p) => p.id === id && p.kind === 'claude-account' && !p.account.loggedIn)
  const accountRows = (title: string, list: readonly Held[], none: string): ReactNode =>
    list.length === 0 ? (
      <SharedRow testId={`hold-no-${title}`} what={title} which={<span className="text-ink-2">none yet</span>} by={null} door={none} go={toAccounts} />
    ) : (
      list.map((h, i) => {
        const p = providers.find((x) => x.id === h.id)
        const models = p && 'models' in p ? (p.models ?? []) : []
        return (
          <SharedRow
            key={h.id}
            testId={`hold-${h.id}`}
            what={title}
            first={i === 0}
            which={
              <span title={models.join(', ') || undefined}>
                {h.label}
                {models.length > 0 ? <span className="text-ink-3"> {few(models, 2)}</span> : null}
                {signedOut(h.id) ? <span className="text-terracotta-strong"> needs sign-in</span> : null}
              </span>
            }
            by={usersOf(h)}
            door="Manage"
            go={toAccounts}
          />
        )
      })
    )

  // a secret is used by the apps that declare it and have it: each set of
  // users is a row, and what no app was given says so
  const secretRows = new Map<string, string[]>()
  for (const name of secrets ?? []) {
    const by = names(apps.filter((a) => a.secrets.some((x) => x.name === name && x.held))).join(', ')
    secretRows.set(by, [...(secretRows.get(by) ?? []), name])
  }
  return (
    <section data-testid="home-hold" aria-labelledby="home-shared" className="mt-12">
      <h2 id="home-shared" className="font-display text-[22px] leading-tight text-ink">
        Shared by your apps
      </h2>
      <p className="mt-1 text-[13.5px] text-ink-2">Entered once. An app runs on the accounts you choose for it, and gets only the secrets it asks for.</p>
      <div className="mt-4">
        <div aria-hidden="true" className={`${COLS} pb-1.5 text-[12.5px] text-ink-3 max-md:hidden`}>
          <span />
          <span />
          <span>Used by</span>
          <span />
        </div>
        <ul className="border-b border-line">
          {accountRows('Subscriptions', held.subscriptions, 'Add one')}
          {accountRows('Model providers', held.providers, 'Add one')}
          {secrets === null || !apps.some((a) => a.secrets.length > 0) ? null : secrets.length === 0 ? (
            <SharedRow
              testId="hold-secrets"
              what="Secrets"
              which={<span className="text-ink-2">none yet</span>}
              by={null}
              door="Add one"
              go={() => changePage({ kind: 'vault' })}
            />
          ) : (
            [...secretRows]
              .sort(([a], [b]) => Number(a === '') - Number(b === ''))
              .map(([by, list], i) => (
                <SharedRow
                  key={by}
                  testId={i === 0 ? 'hold-secrets' : `hold-secrets-${i}`}
                  what="Secrets"
                  first={i === 0}
                  which={<span className="font-mono text-[12.5px]">{few(list)}</span>}
                  by={by}
                  door="Manage"
                  go={() => changePage({ kind: 'vault' })}
                />
              ))
          )}
          {takers.length > 0 ? (
            <SharedRow
              testId="hold-projects"
              what="Projects"
              which={projects.length === 0 ? <span className="text-ink-2">none yet</span> : few(projects.map((p) => p.name))}
              by={names(takers).join(', ')}
              door="See all"
              go={() => changePage({ kind: 'settings', tab: 'projects' })}
            />
          ) : null}
          {machineRows.map((m, i) => (
            // an app's machines are added inside it: its door opens the app
            <SharedRow
              key={m.id}
              testId={i === 0 ? 'hold-machines' : `hold-machines-${i}`}
              what="Machines"
              first={i === 0}
              which={few(m.names)}
              by={m.by}
              door={m.at.saysMachines && opens(m.at) ? `Open ${m.at.name}` : 'Details'}
              go={() =>
                changePage(
                  m.at.saysMachines && opens(m.at)
                    ? { kind: 'app', silo: m.at.silo, app: m.at.app }
                    : { kind: 'silo', id: m.at.silo, recordKey: `platform/${m.at.id}` },
                )
              }
            />
          ))}
          <SharedRow
            testId="hold-people"
            what="People"
            which={others === 0 ? 'you' : `you and ${plural(others, 'more person', 'more people')}`}
            by="every app"
            door="Manage"
            go={() => changePage({ kind: 'settings', tab: 'people' })}
          />
        </ul>
      </div>
    </section>
  )
}

export function Home() {
  const changePage = useStore((s) => s.changePage)
  // an app of Silos' own that is turned off is offered on the Add page, not here
  const offers = appsOnOffer(useStore((s) => s.siloOffers)).filter((o) => !o.turnsOn)
  const loadSilos = useStore((s) => s.loadSilos)
  const { data, error, refused } = useAppsGiven()
  const [update, setUpdate] = useState<SilosUpdate | null>(null)
  useEffect(() => {
    let live = true
    void Promise.resolve(api.update?.())
      .then((u) => {
        if (live && u) setUpdate(u)
      })
      .catch(() => {
        /* left out */
      })
    return () => {
      live = false
    }
  }, [])
  useEffect(() => {
    void loadSilos()
  }, [loadSilos])
  // every place of every app, with or without a door
  const groups = byApp(listed(data?.apps ?? []).filter((a) => !a.part))
  const again = removed(data?.apps ?? [])
  const apps = groups.flat()
  useMachinesCurrent(apps.some((a) => a.saysMachines))

  const title = data === null ? (refused || error ? 'Silos is running.' : null) : headline(apps)

  return (
    <div className="flex-1 overflow-y-auto" data-testid="home">
      <div className="max-w-[72rem] px-4 pb-16 pt-6 sm:px-5 lg:px-11 lg:pt-9">
        <ServerLine update={update} />
        <h1
          data-testid="home-title"
          className="mt-5 min-h-[1.15em] text-balance font-display text-[30px] leading-[1.15] tracking-[-0.015em] text-ink sm:text-[40px]"
        >
          {title}
        </h1>
        {data === null && error && !refused ? <p className="mt-3 text-[13.5px] text-ink-2">The apps couldn’t be read. Reload to try again.</p> : null}
        {apps.length === 0 && data !== null ? <p className="mt-2 text-[14px] text-ink-2">Add an app below.</p> : null}
        {apps.length > 0 ? (
          <section data-testid="home-shelf" aria-label="Apps" className="mt-6">
            <ul className={PANEL}>{groups.flatMap((g) => g.map((a) => <AppRow key={a.id} a={a} placed={g.length > 1} />))}</ul>
          </section>
        ) : null}
        {data !== null && apps.length > 0 ? <Adds apps={apps} /> : null}
        {data !== null ? (
          <section aria-labelledby="home-add" className="mt-10">
            <div className="flex items-baseline justify-between gap-4">
              <h2 id="home-add" className="font-display text-[22px] leading-tight text-ink">
                Add an app
              </h2>
              <button type="button" data-testid="shelf-add" onClick={() => changePage({ kind: 'add' })} className={`text-[13px] ${LINK}`}>
                All apps
              </button>
            </div>
            {offers.length + again.length > 0 ? (
              <ul className="mt-3 border-b border-line">
                {again.map((a) => (
                  <RemovedRow key={a.id} a={a} />
                ))}
                {offers.map((o) => (
                  <OfferRow key={o.id} o={o} />
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-[13.5px] text-ink-2">Every app Silos offers is already here.</p>
            )}
          </section>
        ) : null}
        {data !== null ? <Shared given={data} /> : null}
      </div>
    </div>
  )
}

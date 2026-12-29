// AddPage.tsx — /app: the apps you can add and the ones already here. The
// moment: «What else can this server run?», reached from the rail's «Add» and
// Home's «All apps». Apps alone: the methods, themes and the silos that
// come with Silos are Settings › Silos', one door away at the foot.
import { useStore } from '../store'
import { appsOnOffer } from '../lib/add-app'
import { byApp, itsPageOf, listed, opens, placedName, removed, stateWords } from '../lib/apps'
import { openConsole } from '../lib/router'
import { useMinWidth } from '../hooks/useMinWidth'
import { useAppsGiven } from '../hooks/useAppsGiven'
import { FOCUS, LINK, StateDot } from './AppFacts'
import { OfferRow, OPEN_BTN, QUIET_BTN, RemovedRow } from './AppOffer'
import { AppUpdate } from './AppUpdate'

export function AddPage() {
  const changePage = useStore((s) => s.changePage)
  const silosOffers = useStore((s) => s.siloOffers)
  const { data, refused } = useAppsGiven()
  const offers = appsOnOffer(silosOffers)
  const onPhone = !useMinWidth('md')
  const here = byApp(listed(data?.apps ?? []).filter((a) => a.state !== 'off')).flat()
  const again = removed(data?.apps ?? [])
  return (
    <div className="h-full flex-1 overflow-y-auto" data-testid="add-page">
      <div className="max-w-[72rem] px-4 pb-16 pt-6 sm:px-5 lg:px-11 lg:pt-9">
        <h1 className="font-display text-[30px] leading-[1.15] tracking-[-0.015em] text-ink sm:text-[40px]">Add an app</h1>
        <p className="mt-3 max-w-[62ch] text-pretty text-[14px] leading-relaxed text-ink-2">
          Silos installs each app as its publisher ships it, puts your sign-in in front, gives it the accounts you choose and the secrets it asks for, and keeps
          it up to date.
        </p>
        {refused ? (
          <p className="mt-8 text-[13.5px] text-ink-2">Only the owner of this Silos adds apps.</p>
        ) : (
          <>
            {offers.length + again.length > 0 ? (
              <ul aria-label="Apps you can add" className="mt-7 border-b border-line">
                {again.map((a) => (
                  <RemovedRow key={a.id} a={a} />
                ))}
                {offers.map((o) => (
                  <OfferRow key={o.id} o={o} />
                ))}
              </ul>
            ) : silosOffers !== null ? (
              <p className="mt-7 text-[13.5px] text-ink-2">Every app Silos offers is already here.</p>
            ) : null}
            {here.length > 0 ? (
              <section aria-labelledby="add-here" className="mt-10">
                <h2 id="add-here" className="font-display text-[22px] leading-tight text-ink">
                  Already here
                </h2>
                {/* the same row as an app you can add: name, a line, the action */}
                <ul className="mt-3 border-b border-line">
                  {here.map((a) => {
                    const itsPage = (): void => changePage(itsPageOf(a))
                    return (
                      <li
                        key={a.id}
                        data-testid={`add-here-${a.id}`}
                        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1 border-t border-line px-4 py-4 sm:px-5 md:grid-cols-[12.5rem_minmax(0,1fr)_14rem]"
                      >
                        <h3 className="min-w-0 break-words font-display text-[19px] leading-tight text-ink">
                          <button type="button" onClick={itsPage} className={`rounded-sm text-left hover:text-terracotta-strong ${FOCUS}`}>
                            {a.name}
                          </button>
                        </h3>
                        <p className="flex min-w-0 items-center gap-2 text-[13.5px] text-ink-2 max-md:col-span-2 max-md:row-start-2">
                          <StateDot state={a.state} />
                          {stateWords(a)}
                          {placedName(a, here) !== a.name || (!a.door && !a.part) ? `, on ${a.where}` : ''}
                        </p>
                        <div className="justify-self-end max-md:col-start-2 max-md:row-start-1">
                          {opens(a) ? (
                            <button
                              type="button"
                              aria-label={`Open ${placedName(a, here)}`}
                              onClick={() => (a.part ? openConsole(onPhone) : changePage({ kind: 'app', silo: a.silo, app: a.app }))}
                              className={OPEN_BTN}
                            >
                              Open
                            </button>
                          ) : (
                            <button type="button" aria-label={`${placedName(a, here)}'s page`} onClick={itsPage} className={QUIET_BTN}>
                              Its page
                            </button>
                          )}
                        </div>
                        {a.update ? (
                          <div className="col-span-full max-w-[34rem] md:col-start-2">
                            <AppUpdate a={a} />
                          </div>
                        ) : null}
                      </li>
                    )
                  })}
                </ul>
              </section>
            ) : null}
            <p className="mt-10 text-[13px] text-ink-3">
              Methods, themes and the silos that come with Silos are in{' '}
              <button type="button" data-testid="add-settings-silos" onClick={() => changePage({ kind: 'settings', tab: 'silos' })} className={LINK}>
                Settings › Silos
              </button>
              .
            </p>
          </>
        )}
      </div>
    </div>
  )
}

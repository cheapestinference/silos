// PartPage.tsx — the page of an app that is part of Silos (/silo/<id>): the
// same header and lines as any app's page, from GET /api/apps, and its one
// switch. It has no instance: nothing to start, upgrade or retire. The
// moment: «I don't use this here — take it out of the way», and back.
import { useState } from 'react'
import { useStore } from '../../store'
import { useAppsGiven } from '../../hooks/useAppsGiven'
import { useTurnOn } from '../../hooks/useTurnOn'
import { usePeople } from '../../hooks/usePeople'
import { useMinWidth } from '../../hooks/useMinWidth'
import { openConsole } from '../../lib/router'
import { stateWord } from '../../lib/apps'
import type { SiloDescriptor } from '../../lib/types'
import { Fact, PageHeader } from '../PageHeader'
import { AppFacts, Given, STATE_DOT } from '../AppFacts'
import { AppUpdate } from '../AppUpdate'
import { OPEN_BTN, QUIET_BTN } from '../AppOffer'
import { SiloSeal } from './SiloPage'

export function PartPage({ d }: { d: SiloDescriptor }) {
  const changePage = useStore((s) => s.changePage)
  const onPhone = !useMinWidth('md')
  const { data, refused } = useAppsGiven()
  const turn = useTurnOn()
  // turning Silos' own apps off and on is the owner's; somebody the owner added
  // is not offered what would be refused
  const added = usePeople().view?.mayManage === false
  const [asking, setAsking] = useState(false)
  const name = d.part!.name
  const on = d.state !== 'disabled'
  const a = data?.apps.find((x) => x.silo === d.id && x.part !== undefined)
  return (
    <div className="flex flex-1 flex-col overflow-hidden" data-testid="part-page">
      <PageHeader
        crumbs={[{ label: 'Home', onClick: () => changePage(null) }]}
        seal={<SiloSeal silo={d} />}
        title={name}
        facts={
          a ? (
            <Fact className="gap-4 whitespace-normal">
              <span className="flex items-center gap-1.5 text-ink">
                <span aria-hidden="true" className={`h-[7px] w-[7px] rounded-full ${STATE_DOT[a.state] ?? 'bg-ink/25'}`} />
                {stateWord(a)}
              </span>
              {a.version ? <span>version {a.version}</span> : null}
              <span>on {a.where}</span>
            </Fact>
          ) : null
        }
        actions={
          on ? (
            <button type="button" onClick={() => openConsole(onPhone)} className={OPEN_BTN}>
              Open
            </button>
          ) : null
        }
      />
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-[40rem] px-4 pb-12 pt-4 sm:px-5">
          {d.description ? <p className="text-pretty text-[13.5px] leading-relaxed text-ink-2">{d.description}</p> : null}
          {a ? (
            <>
              <AppUpdate a={a} />
              <dl className="mt-5">
                {a.engines.map((e) => (
                  <Given key={e.engine} what={e.label}>
                    {e.runsOn.map((o) => o.label).join(', ')}
                  </Given>
                ))}
                {d.part!.holds ? <Given what="Inside">{d.part!.holds}</Given> : null}
                <AppFacts a={a} />
              </dl>
            </>
          ) : null}
          {refused || added ? null : (
            <section className="mt-8 border-t border-line pt-5" data-testid="part-switch">
              {!on ? (
                <>
                  <p className="text-[13.5px] text-ink-2">The {name} is off: its pages are hidden. Your agents, automations and heartbeats keep running.</p>
                  <button type="button" data-testid="part-turn-on" onClick={() => void turn(d.id)} className={`mt-3 ${OPEN_BTN}`}>
                    Turn on the {name}
                  </button>
                </>
              ) : asking ? (
                <div role="group" aria-label={`Turn off the ${name}`}>
                  <p className="text-pretty text-[13.5px] leading-relaxed text-ink">
                    This only hides the {name}: your agents, automations and heartbeats keep running — to stop them, first pause them in Automations and set
                    each agent to «Only when told» on its page.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      data-testid="part-turn-off-confirm"
                      onClick={() => {
                        setAsking(false)
                        void turn(d.id, false)
                      }}
                      className={OPEN_BTN}
                    >
                      Turn off
                    </button>
                    <button type="button" onClick={() => setAsking(false)} className={QUIET_BTN}>
                      Keep it on
                    </button>
                  </div>
                </div>
              ) : (
                <button type="button" data-testid="part-turn-off" onClick={() => setAsking(true)} className={QUIET_BTN}>
                  Turn off the {name}…
                </button>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

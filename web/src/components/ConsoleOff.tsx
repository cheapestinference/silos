// ConsoleOff.tsx — what every page of the Console answers while the owner
// has it turned off (a link, a notification, a bookmark): that it is off,
// that nothing stopped, and the gesture that turns it back on.
import { useStore } from '../store'
import { useTurnOn } from '../hooks/useTurnOn'
import { usePeople } from '../hooks/usePeople'
import { partSilos } from '../lib/rail'
import { OPEN_BTN } from './AppOffer'
import { LINK } from './AppFacts'

export function ConsoleOff() {
  const silo = partSilos(useStore((s) => s.silos))[0]
  const changePage = useStore((s) => s.changePage)
  const turnOn = useTurnOn()
  // somebody the owner added cannot turn it on: told who does
  const added = usePeople().view?.mayManage === false
  if (!silo) return null
  return (
    <div className="flex-1 overflow-y-auto" data-testid="console-off">
      <div className="max-w-[40rem] px-4 pb-16 pt-10 sm:px-5 lg:px-11">
        <h1 className="font-display text-[30px] leading-[1.15] tracking-[-0.015em] text-ink sm:text-[36px]">The {silo.part!.name} is off</h1>
        <p className="mt-3 text-pretty text-[14px] leading-relaxed text-ink-2">
          Its pages are hidden; your agents, automations and heartbeats keep running and nothing was deleted.{' '}
          {added ? 'The owner of this Silos turns it on.' : 'Turn it on here, or from «Add an app».'}
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13.5px]">
          {added ? (
            <button type="button" onClick={() => changePage(null)} className={LINK}>
              Home
            </button>
          ) : (
            <>
              <button type="button" data-testid="console-turn-on" onClick={() => void turnOn(silo.id)} className={OPEN_BTN}>
                Turn on the {silo.part!.name}
              </button>
              <button type="button" onClick={() => changePage({ kind: 'add' })} className={LINK}>
                Add an app
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

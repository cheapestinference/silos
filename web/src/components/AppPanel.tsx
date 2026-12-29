// AppPanel.tsx — everything about ONE app, opened from its entry in the apps
// rail while the owner is in it. The moment: «I am working in this app: what
// is it on, and can I change it without leaving?». Its state and release,
// what each engine it starts runs on (changed right here, EngineRow), the
// machines it works on, what else it was given, and the door to its page — where it is started, stopped
// and upgraded. The app's frame stays as it was underneath.
// Beside the rail at a desk; a sheet from the bottom on a phone.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useStore } from '../store'
import { api, type AppGiven, type InstanceEngine } from '../lib/api'
import { newerWords, stateWord } from '../lib/apps'
import { AppFacts, FOCUS, Given, LINK, StateDot } from './AppFacts'
import { AppMachines } from './AppMachines'
import { AppUpdate } from './AppUpdate'
import { useMachinesCurrent } from '../hooks/useMachinesCurrent'
import { useModalBehavior } from './Modal'
import { EngineRow } from './silo/EngineRow'

export function AppPanel({ a, anchor, onPhone, onClose }: { a: AppGiven; anchor: RefObject<HTMLElement | null>; onPhone: boolean; onClose: () => void }) {
  const changePage = useStore((s) => s.changePage)
  const siloTick = useStore((s) => s.siloTick)
  const card = useRef<HTMLDivElement>(null)
  useModalBehavior(card, onClose)
  useMachinesCurrent(a.saysMachines === true)
  const recordKey = `platform/${a.id}`
  const [engines, setEngines] = useState<InstanceEngine[] | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const why = (e: unknown): void => setFailed(e instanceof Error ? e.message : String(e))
  useEffect(() => {
    let live = true
    api.silos
      .offers(a.silo, recordKey)
      .then((r) => {
        if (live) setEngines(r.engines ?? [])
      })
      .catch((e: unknown) => {
        if (live) why(e)
      })
    return () => {
      live = false
    }
  }, [a.silo, recordKey, siloTick])
  const give = async (engine: string, account: string | null, model?: string): Promise<void> => {
    setFailed(null)
    try {
      await api.silos.setAccount(a.silo, { key: recordKey, engine, account, ...(model !== undefined ? { model } : {}) })
      setEngines((await api.silos.offers(a.silo, recordKey)).engines ?? [])
    } catch (e) {
      why(e)
    }
  }
  // beside its entry, kept whole on the screen as it grows
  const [top, setTop] = useState(12)
  useLayoutEffect(() => {
    if (onPhone || !card.current) return
    const place = (): void => {
      const from = anchor.current?.getBoundingClientRect().top ?? 12
      setTop(Math.max(12, Math.min(from, window.innerHeight - (card.current?.offsetHeight ?? 0) - 12)))
    }
    place()
    window.addEventListener('resize', place)
    const grows = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    grows?.observe(card.current)
    return () => {
      window.removeEventListener('resize', place)
      grows?.disconnect()
    }
  }, [anchor, onPhone])
  const itsPage = (): void => changePage({ kind: 'silo', id: a.silo, recordKey })
  // the shade takes the clicks the app's frame would keep to itself; the rail
  // stays free of it, so another entry is one click away
  return createPortal(
    <div
      data-testid="app-panel-shade"
      className="fixed inset-0 z-40 max-md:bg-ink/15 md:left-[76px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-label={a.name}
        tabIndex={-1}
        data-testid="app-panel"
        style={onPhone ? undefined : { top }}
        className="absolute overflow-y-auto border-line bg-canvas px-5 pb-4 pt-4 shadow-xl outline-none max-md:inset-x-0 max-md:bottom-0 max-md:max-h-[85dvh] max-md:rounded-t-2xl max-md:border-t max-md:pb-[max(1rem,env(safe-area-inset-bottom))] md:left-2 md:max-h-[calc(100dvh-24px)] md:w-[23rem] md:rounded-2xl md:border"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 className="font-display text-[22px] leading-tight text-ink">{a.name}</h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className={`-mr-1.5 rounded-md p-1.5 text-ink-3 hover:bg-ink/[0.05] hover:text-ink max-md:p-3 ${FOCUS}`}
          >
            <X size={15} />
          </button>
        </div>
        <p className="flex flex-wrap items-center gap-x-2 text-[12.5px] text-ink-2">
          <StateDot state={a.state} />
          {[a.version, stateWord(a)].filter(Boolean).join(', ')}
          {a.availableVersion ? (
            <button type="button" onClick={itsPage} className={`font-medium ${LINK}`}>
              {newerWords(a.availableVersion)}
            </button>
          ) : null}
        </p>
        <AppUpdate a={a} onOpen={onClose} />
        {failed ? (
          <p role="alert" className="mt-3 text-[12.5px] text-terracotta-strong">
            {failed}
          </p>
        ) : null}
        <div className="mb-4 mt-4 flex flex-col gap-5">
          {(engines ?? []).map((e) => (
            <EngineRow
              key={e.engine}
              e={e}
              onPick={(account, model) => give(e.engine, account, model)}
              onSignedIn={() => useStore.setState((s) => ({ siloTick: s.siloTick + 1 }))}
            />
          ))}
          {engines === null && failed === null && a.engines.length > 0 ? <p className="text-[12.5px] text-ink-3">Reading what it runs on…</p> : null}
        </div>
        <dl>
          {a.machines !== undefined ? (
            <Given what="Works on">
              <AppMachines a={a} most={6} />
            </Given>
          ) : null}
          <AppFacts a={a} />
        </dl>
        <div className="border-t border-line pt-3 text-[13px]">
          <button type="button" data-testid="app-panel-manage" onClick={itsPage} className={`font-medium ${LINK}`}>
            {a.name}’s page
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

// AppOffer.tsx — the apps you can add, as rows: Home's «Add», the Add page.
// Quieter than an app that is here (nothing of it is yet): its name, what it
// is in one line and one button, which opens the sheet that adds it. A retired
// app is one of them: its silo stays approved, so adding it again is a start,
// on the data and the accounts it had.
import { useState } from 'react'
import { useStore } from '../store'
import { useTurnOn } from '../hooks/useTurnOn'
import { offerName } from '../lib/add-app'
import { itsPageOf, whatItIs } from '../lib/apps'
import { api, type AppGiven } from '../lib/api'
import type { SiloAvailable } from '../lib/types'
import { FOCUS } from './AppFacts'

export const QUIET_BTN = `min-h-9 shrink-0 rounded-lg border border-line px-3.5 text-[13px] font-medium text-ink hover:border-ink-3 max-md:min-h-11 ${FOCUS}`
export const OPEN_BTN = `min-h-9 shrink-0 rounded-lg bg-ink px-3.5 text-[13px] font-medium text-canvas hover:bg-ink/85 max-md:min-h-11 ${FOCUS}`

// an add left half done — never the one whose sheet is open right now
const useBegun = (o: SiloAvailable): boolean => useStore((s) => o.pending === true && s.addingApp !== o.id)

export function AddButton({ o, primary = false }: { o: SiloAvailable; primary?: boolean }) {
  const add = useStore((s) => s.setAddingApp)
  const turnOn = useTurnOn()
  const begun = useBegun(o)
  return (
    <button
      type="button"
      data-testid={`add-app-${o.id}`}
      onClick={() => (o.turnsOn ? void turnOn(o.id) : add(o.id))}
      className={primary ? OPEN_BTN : QUIET_BTN}
    >
      {begun ? 'Finish adding' : `Add ${offerName(o)}`}
    </button>
  )
}

export function OfferRow({ o }: { o: SiloAvailable }) {
  const what = whatItIs(offerName(o), o.description)
  const begun = useBegun(o)
  return (
    <li
      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1 border-t border-line px-4 py-4 sm:px-5 md:grid-cols-[12.5rem_minmax(0,1fr)_14rem]"
      data-testid={`offer-${o.id}`}
    >
      <h3 className="min-w-0 break-words font-display text-[19px] leading-tight text-ink">{offerName(o)}</h3>
      <div className="min-w-0 max-md:col-span-2 max-md:row-start-2">
        {what ? <p className="text-pretty text-[13.5px] leading-snug text-ink-2">{what}</p> : null}
        {begun ? <p className="mt-1 text-[13px] font-medium text-terracotta-strong">You started adding it and did not finish.</p> : null}
      </div>
      <div className="justify-self-end max-md:col-start-2 max-md:row-start-1">
        <AddButton o={o} />
      </div>
    </li>
  )
}

export function RemovedRow({ a }: { a: AppGiven }) {
  const changePage = useStore((s) => s.changePage)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState<string | null>(null)
  async function add(): Promise<void> {
    // a secret it needs is gone, or its silo is off: its page says which
    if (!a.startable) {
      changePage(itsPageOf(a))
      return
    }
    setBusy(true)
    setRefused(null)
    try {
      await api.silos.kernelVerb(a.silo, { key: `platform/${a.id}`, name: 'start-instance' })
      useStore.setState((s) => ({ siloTick: s.siloTick + 1 }))
      changePage({ kind: 'app', silo: a.silo, app: a.app })
    } catch (e) {
      setRefused(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <li
      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1 border-t border-line px-4 py-4 sm:px-5 md:grid-cols-[12.5rem_minmax(0,1fr)_14rem]"
      data-testid={`offer-removed-${a.silo}`}
    >
      <h3 className="min-w-0 break-words font-display text-[19px] leading-tight text-ink">
        <button type="button" onClick={() => changePage(itsPageOf(a))} className={`rounded-sm text-left hover:text-terracotta-strong ${FOCUS}`}>
          {a.name}
        </button>
      </h3>
      <div className="min-w-0 max-md:col-span-2 max-md:row-start-2">
        <p className="text-pretty text-[13.5px] leading-snug text-ink-2">
          {a.dataKept
            ? 'You had it here. Its data is still on this machine, and adding it again uses it.'
            : 'You had it here. None of its data is left: adding it again starts fresh.'}
        </p>
        {refused ? (
          <p role="alert" className="mt-1 text-[13px] text-terracotta-strong">
            {refused}
          </p>
        ) : null}
      </div>
      <div className="justify-self-end max-md:col-start-2 max-md:row-start-1">
        <button type="button" data-testid={`add-app-${a.silo}`} disabled={busy} onClick={() => void add()} className={`${QUIET_BTN} disabled:opacity-60`}>
          {busy ? 'Adding…' : `Add ${a.name}`}
        </button>
      </div>
    </li>
  )
}

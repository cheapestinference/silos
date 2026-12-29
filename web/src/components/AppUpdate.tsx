// AppUpdate.tsx — the app's own word that a newer version of its silo waits
// for the owner, on its card, panel and page; the button opens the sheet that
// says what changes and applies it (UpdateAppSheet.tsx).
import { useStore } from '../store'
import type { AppGiven } from '../lib/api'
import { FOCUS } from './AppFacts'

export function AppUpdate({ a, onOpen }: { a: AppGiven; onOpen?: () => void }) {
  const update = useStore((s) => s.setUpdatingApp)
  if (!a.update) return null
  return (
    <div
      className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-lg bg-terracotta-soft px-3 py-2"
      data-testid={`app-update-${a.id}`}
    >
      <p className="min-w-0 text-pretty text-[12.5px] leading-snug text-ink">Silos has a newer way to run {a.name}.</p>
      <button
        type="button"
        onClick={() => {
          onOpen?.()
          update({ silo: a.silo, id: a.id })
        }}
        className={`rounded-sm text-[13px] font-medium text-terracotta-strong underline-offset-2 hover:underline max-md:min-h-11 ${FOCUS}`}
      >
        See what changes
      </button>
    </div>
  )
}

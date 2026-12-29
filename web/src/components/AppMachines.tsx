// AppMachines.tsx — the machines an app works on, as its panel and its page
// list them: the one it runs on first, then the ones the app says it has
// (AppGiven.machines), each with its kind and state in the app's own words.
// Read-only, and text alone: nothing of it is a link.
import type { AppGiven } from '../lib/api'

export function AppMachines({ a, most = Infinity }: { a: AppGiven; most?: number }) {
  const all = a.machines ?? []
  return (
    <div className="w-full min-w-0" data-testid="app-machines">
      <ul className="flex flex-col gap-1">
        <li className="text-ink">{a.where}</li>
        {all.slice(0, most).map((m, i) => (
          <li key={i} className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <span className="min-w-0 break-words text-ink">{m.name}</span>
            {m.kind || m.state ? <span className="min-w-0 break-words text-[12.5px] text-ink-3">{[m.kind, m.state].filter(Boolean).join(', ')}</span> : null}
          </li>
        ))}
        {all.length > most ? <li className="text-ink-3">and {all.length - most} more</li> : null}
      </ul>
      <p className="mt-1.5 text-pretty text-[12.5px] leading-snug text-ink-3">Other machines are added and removed inside {a.name}.</p>
    </div>
  )
}

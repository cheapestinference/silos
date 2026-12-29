// Adds.tsx — Home's «What Silos adds» (docs/product/surfaces/home.md): the
// pieces Silos puts around the apps, one row each, and for every app whether
// it has that piece today. A table: the apps are the columns, so a gap is
// seen as a gap. Read-only; each row's door is where the piece is managed.
import { useStore } from '../../store'
import type { AppGiven } from '../../lib/api'
import { whatSilosAdds, type AddsCell, type Mark } from '../../lib/adds'
import { placedName } from '../../lib/apps'
import { usePeople } from '../../hooks/usePeople'
import { LINK } from '../AppFacts'

// filled: Silos does it · half: for a part · hollow: it does not
const MARK: Record<Mark, string> = {
  yes: 'bg-terracotta',
  part: 'bg-[linear-gradient(90deg,var(--terracotta)_50%,transparent_50%)] ring-1 ring-inset ring-terracotta',
  no: 'ring-1 ring-inset ring-ink/25',
}
const SAYS: Record<Mark, string> = { yes: 'Silos does it', part: 'in part', no: 'not from Silos' }

function Cell({ cell, app }: { cell: AddsCell; app: string }) {
  return (
    <td className="px-3 py-3 align-top max-md:block max-md:px-0 max-md:py-[3px]">
      <span className="flex items-baseline gap-2 text-[13px] leading-5">
        <span aria-hidden="true" className={`relative top-[1px] h-[9px] w-[9px] shrink-0 rounded-full ${MARK[cell.mark]}`} />
        <span className="sr-only">{SAYS[cell.mark]}:</span>
        <span className="w-[4.5rem] shrink-0 text-ink-3 md:hidden">{app}</span>
        <span className={`min-w-0 break-words ${cell.mark === 'no' ? 'text-ink-3' : 'text-ink'}`}>{cell.fact}</span>
      </span>
    </td>
  )
}

export function Adds({ apps }: { apps: readonly AppGiven[] }) {
  const changePage = useStore((s) => s.changePage)
  const people = usePeople().view
  const pieces = whatSilosAdds({ remoteSignIn: people?.remoteSignIn ?? false, people: people?.remoteSignIn ? people.people.length : 0 }, apps)
  // an app in two places has a column for each, named by its place
  const columns = apps.map((a) => placedName(a, apps))
  return (
    <section data-testid="home-adds" aria-labelledby="home-adds-title" className="mt-12">
      <h2 id="home-adds-title" className="font-display text-[22px] leading-tight text-ink">
        What Silos adds
      </h2>
      <p className="mt-1 max-w-[46rem] text-[13.5px] text-ink-2">
        Around each app, without changing it. A filled mark is something Silos does for that app today; a hollow one is left to the app.
      </p>
      <table className="mt-4 w-full border-collapse border-b border-line text-left max-md:block">
        <thead className="max-md:hidden">
          <tr className="text-[12.5px] text-ink-3">
            <th scope="col" className="w-[19rem] pb-1.5 font-normal">
              <span className="sr-only">Piece</span>
            </th>
            {columns.map((c, i) => (
              <th key={apps[i]!.id} scope="col" className="px-3 pb-1.5 font-normal">
                {c}
              </th>
            ))}
            <th scope="col" className="w-[6.5rem] pb-1.5 font-normal">
              <span className="sr-only">Where it is managed</span>
            </th>
          </tr>
        </thead>
        <tbody className="max-md:block">
          {pieces.map((p) => (
            <tr key={p.id} data-testid={`adds-${p.id}`} className="border-t border-line max-md:relative max-md:block max-md:py-3">
              <th scope="row" className="py-3 pr-4 align-top font-normal max-md:block max-md:py-0 max-md:pb-1.5 max-md:pr-24">
                <span className="block text-[13.5px] font-medium leading-5 text-ink">{p.name}</span>
                <span className="mt-0.5 block text-[12.5px] leading-[1.45] text-ink-2">{p.what}</span>
              </th>
              {p.apps.map((c, i) => (
                <Cell key={apps[i]!.id} cell={c} app={columns[i]!} />
              ))}
              <td className="py-3 text-right align-top max-md:absolute max-md:right-0 max-md:top-3 max-md:py-0">
                <button type="button" aria-label={`${p.door.label}: ${p.name}`} onClick={() => changePage(p.door.page)} className={`text-[13px] ${LINK}`}>
                  {p.door.label}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

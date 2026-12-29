// Who reaches what runs here, said the same everywhere: you — and, with people
// added, how many more, with the door to Settings › People.
import { useStore } from '../store'
import { useOtherPeople } from '../hooks/usePeople'

// `door`: «you» alone opens Settings › People too (Home's server line).
export function ReachedBy({ after = ', signed in', door = false }: { after?: string; door?: boolean }) {
  const changePage = useStore((s) => s.changePage)
  const others = useOtherPeople()
  const link = 'rounded-sm text-terracotta-strong hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-terracotta'
  const people = (): void => changePage({ kind: 'settings', tab: 'people' })
  if (others === 0)
    return door ? (
      <>
        <button type="button" data-testid="reached-by-people" onClick={people} className={link}>
          you
        </button>
        {after}
      </>
    ) : (
      <>you{after}</>
    )
  return (
    <span>
      you and{' '}
      <button type="button" data-testid="reached-by-people" onClick={people} className={link}>
        {others} more {others === 1 ? 'person' : 'people'}
      </button>
      {after}
    </span>
  )
}

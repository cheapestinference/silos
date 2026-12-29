// Berth.tsx — one app's wide row, on Home and the Add page: its name and
// state on the left, what it was given in the middle, what it asks of the
// owner and its one action on the right. On a phone the row stacks: name and
// action, then the rest.
import type { ReactNode } from 'react'

export function Berth({
  name,
  sub,
  facts,
  action,
  asks,
  testId,
  state,
}: {
  name: ReactNode
  /** its state and version, under the name */
  sub?: ReactNode
  facts?: ReactNode
  action?: ReactNode
  asks?: ReactNode
  testId: string
  state?: string
}) {
  return (
    <li
      data-testid={testId}
      data-state={state}
      className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-6 gap-y-3 px-4 py-5 sm:px-5 md:grid-cols-[12.5rem_minmax(0,1fr)_14rem] md:grid-rows-[auto_1fr]"
    >
      <div className="col-start-1 row-start-1 min-w-0 md:row-span-2">
        <h3 className="break-words font-display text-[24px] leading-tight text-ink">{name}</h3>
        {sub ? <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-2">{sub}</p> : null}
      </div>
      <div className="col-start-2 row-start-1 justify-self-end md:col-start-3">{action}</div>
      {facts ? <div className="col-span-2 row-start-2 min-w-0 md:col-span-1 md:col-start-2 md:row-span-2 md:row-start-1">{facts}</div> : null}
      {asks ? <div className="col-span-2 row-start-3 min-w-0 empty:hidden md:col-span-1 md:col-start-3 md:row-start-2">{asks}</div> : null}
    </li>
  )
}

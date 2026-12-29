// ListDetail.tsx — a list beside what it opens (Settings › Memories, Skills).
// At a desk the two sit side by side. A phone has room for one: the list
// takes the page, and what a row opens slides over it in a Sheet that closes
// back to the list — never two panes scrolling inside the page.
import type { ReactNode } from 'react'
import { useMinWidth } from '../hooks/useMinWidth'
import { Sheet } from './Sheet'

export function ListDetail({
  list,
  intro,
  title,
  detail,
  banner,
  onClose,
}: {
  list: ReactNode
  /** what the list is, said while nothing is open (on a phone, at its foot) */
  intro: ReactNode
  /** the open item's name — the sheet's title; null while nothing is open */
  title: string | null
  detail: ReactNode
  banner?: ReactNode
  onClose: () => void
}) {
  const wide = useMinWidth('md')
  if (wide) {
    return (
      <div className="flex h-full min-h-0 flex-1 flex-row overflow-hidden">
        <div className="w-60 shrink-0 overflow-y-auto border-r border-line px-2 py-3">{list}</div>
        <div className="flex-1 overflow-y-auto px-8 py-5">{title === null ? intro : detail}</div>
      </div>
    )
  }
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-2 py-3">
      {list}
      <div className="mt-5 border-t border-line px-2 pb-6 pt-4">{intro}</div>
      {title !== null ? (
        <Sheet title={title} banner={banner} onClose={onClose}>
          <div className="pt-3">{detail}</div>
        </Sheet>
      ) : null}
    </div>
  )
}

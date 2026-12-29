// AppRail.tsx — the apps rail, on every page. The moment it serves: «I open
// Silos to see what runs here, and go to it». Home, the Console (Silos' own
// agents, with their sidebar), one entry per app with a door, Add (the apps you
// can add) and Settings. At a desk a narrow column at the far left; on a phone
// a bar at the bottom, put away while a conversation is open (its composer
// needs the room; the list, one tap back, has the bar again).
// The entries are links: they open in a tab of their own like any other. The
// one of the app you are in opens its panel instead (AppPanel), and says so
// with a chevron.
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { ArrowUp, ChevronRight, ChevronUp } from 'lucide-react'
import { HomeIcon, NewIcon, PlatformSettingsIcon } from '../lib/icons'
import { lastConsole, panelApp, partSilos, railCurrent, railEntries, type RailEntry } from '../lib/rail'
import { openConsole, routeOf } from '../lib/router'
import type { AppGiven } from '../lib/api'
import { newerWords, stateWord } from '../lib/apps'
import { useAppsGiven } from '../hooks/useAppsGiven'
import { useMinWidth } from '../hooks/useMinWidth'
import { useStore } from '../store'
import { AppPanel } from './AppPanel'
import { StateDot } from './AppFacts'
import { Logo } from './Logo'

const GLYPH: Partial<Record<RailEntry['kind'], ReactNode>> = {
  home: <HomeIcon size={18} strokeWidth={1.75} />,
  add: <NewIcon size={18} strokeWidth={1.75} />,
  settings: <PlatformSettingsIcon size={18} strokeWidth={1.75} />,
}
function Entry({ e, current, onPhone, app }: { e: RailEntry; current: boolean; onPhone: boolean; app: AppGiven | null }) {
  const changePage = useStore((s) => s.changePage)
  const silos = useStore((s) => s.silos)
  // an app that is part of Silos returns to where the owner last was in it
  const href = e.part !== undefined ? (lastConsole(silos)?.route ?? e.part) : routeOf({ page: e.page })
  // the app the owner is in: this entry opens its panel
  const at = useRef<HTMLAnchorElement>(null)
  const [open, setOpen] = useState(false)
  const inIt = app !== null
  useEffect(() => {
    if (!inIt) setOpen(false)
  }, [inIt])
  const go = (ev: MouseEvent): void => {
    // ⌘-click, middle click…: the browser's own (a new tab)
    if (ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return
    ev.preventDefault()
    if (inIt) setOpen((v) => !v)
    else if (e.part !== undefined) openConsole(onPhone)
    else changePage(e.page)
  }
  const said = [
    e.kind === 'add' ? 'Add an app' : e.name,
    e.state ? stateWord({ state: e.state }) : null,
    e.trouble && e.trouble !== e.state ? e.trouble : null,
    e.newer ? newerWords(e.newer) : null,
  ]
    .filter(Boolean)
    .join(', ')
  return (
    <>
      <a
        ref={at}
        href={href}
        onClick={go}
        aria-label={inIt ? `${said}: what it runs on` : said}
        title={inIt ? `${said}: what it runs on, and its page` : said}
        aria-current={current ? 'page' : undefined}
        {...(inIt
          ? {
              role: 'button',
              'aria-haspopup': 'dialog' as const,
              'aria-expanded': open,
              onKeyDown: (ev: KeyboardEvent) => {
                if (ev.key === ' ') {
                  ev.preventDefault()
                  setOpen((v) => !v)
                }
              },
            }
          : {})}
        data-testid={`rail-app-${e.id}`}
        data-state={e.state ?? undefined}
        data-newer={e.newer ?? undefined}
        className={`relative flex h-[52px] w-[60px] shrink-0 flex-col max-md:w-auto max-md:min-w-[60px] max-md:flex-1 items-center justify-center gap-0.5 rounded-xl transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-terracotta ${
          current ? 'bg-canvas text-ink' : 'text-ink-2 hover:bg-canvas/60 hover:text-ink'
        }`}
      >
        <span aria-hidden="true" className="flex h-6 items-center font-display text-[19px] leading-none">
          {GLYPH[e.kind] ?? e.name.slice(0, 1).toUpperCase()}
        </span>
        <span aria-hidden="true" className="flex max-w-full items-center gap-1 px-1 text-[10.5px] leading-4">
          {e.state ? <StateDot state={e.state} small /> : null}
          <span className="truncate">{e.name}</span>
          {inIt ? (
            onPhone ? (
              <ChevronUp size={11} strokeWidth={2.5} className="-mx-0.5 shrink-0" />
            ) : (
              <ChevronRight size={11} strokeWidth={2.5} className="-mx-0.5 shrink-0" />
            )
          ) : null}
        </span>
        {/* said with a shape as well as a colour */}
        {e.trouble ? (
          <span
            aria-hidden="true"
            data-testid={`rail-trouble-${e.id}`}
            className="absolute left-2 top-1.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-terracotta-soft text-[10px] font-bold leading-none text-terracotta-strong"
          >
            !
          </span>
        ) : null}
        {e.newer ? (
          <span
            aria-hidden="true"
            className="absolute right-2 top-1.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-terracotta-soft text-terracotta-strong"
          >
            <ArrowUp size={9} strokeWidth={3} />
          </span>
        ) : null}
      </a>
      {inIt && open ? <AppPanel a={app} anchor={at} onPhone={onPhone} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

export function AppRail() {
  const page = useStore((s) => s.page)
  const silos = useStore((s) => s.silos)
  const list = useStore((s) => s.mobileView === 'list')
  const talking = useStore((s) => s.page?.kind === 'agent' && (s.selected !== null || s.newChatOpen))
  const onPhone = !useMinWidth('md')
  const { data, refused } = useAppsGiven()
  const entries = railEntries(silos, data, refused)
  // on a phone the list of conversations is the Console, whatever is under it
  const current = onPhone && list ? (partSilos(silos)[0]?.id ?? 'console') : railCurrent(page, silos)
  const draw = (e: RailEntry): ReactNode => (
    <Entry key={e.id} e={e} current={e.id === current} onPhone={onPhone} app={e.id === current ? panelApp(page, data) : null} />
  )
  return (
    <nav
      aria-label="Apps"
      data-testid="apps-rail"
      className={`${talking && !list ? 'max-md:hidden' : ''} flex shrink-0 border-line bg-panel max-md:order-last max-md:gap-1 max-md:overflow-x-auto max-md:border-t max-md:px-1 max-md:py-1 max-md:pb-[max(0.25rem,env(safe-area-inset-bottom))] md:w-[76px] md:flex-col md:items-center md:border-r md:py-3`}
    >
      <span className="mb-3 max-md:hidden">
        <Logo size={20} />
      </span>
      <div className="flex min-h-0 min-w-0 flex-1 gap-1 max-md:contents md:flex-col md:items-center md:gap-2 md:overflow-y-auto">
        {entries.filter((e) => e.kind !== 'settings').map(draw)}
      </div>
      <div className="max-md:contents md:pt-2">{entries.filter((e) => e.kind === 'settings').map(draw)}</div>
    </nav>
  )
}

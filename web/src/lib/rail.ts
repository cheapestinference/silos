// rail.ts — the apps rail read as data (components/AppRail.tsx draws it):
// which entries it holds and which one the owner is in. Silos is a launcher:
// Home, the Console (Silos' own agents — every page that existed before the
// launcher) and one entry per app with a door. Pure, but for the last place
// inside the Console, kept for this browser session (openConsole, router.ts).
import type { Page, SettingsTab } from '../store'
import type { AppGiven, AppsGiven } from './api'
import type { SiloDescriptor } from './types'
import { listed, opens } from './apps'
import { routeToState, settingsSection } from './routes'
import { activeSilos, siloName } from './silo-view'

export interface RailEntry {
  id: string
  kind: 'home' | 'app' | 'add' | 'settings'
  name: string
  /** where it goes — the Console's own place is openConsole's to say */
  page: Page
  /** an app's state (GET /api/apps); null = not an app, or not read yet */
  state: string | null
  /** its upstream's newest release, while newer than the installed one */
  newer: string | null
  /** a place of the app that is in trouble, in words: the entry is marked */
  trouble?: string
  /** an app that is part of Silos: the page of Silos' own where it starts */
  part?: string
}

const place = (id: string, kind: RailEntry['kind'], name: string, page: Page): RailEntry => ({ id, kind, name, page, state: null, newer: null })
// the silos installed here that bring an app which opens inside Silos
export const withDoors = (silos: readonly SiloDescriptor[]): SiloDescriptor[] => activeSilos(silos).filter((s) => (s.doors?.length ?? 0) > 0)

// the apps that are part of Silos (the Console): declared by a silo, turned
// off and on — never installed, never removed
export const partSilos = (silos: readonly SiloDescriptor[]): SiloDescriptor[] => silos.filter((s) => s.part !== undefined)
// the Console is off: the owner turned its silo off. Anything else (not read
// yet, or a silo Silos could not install) leaves it on.
export const consoleOff = (silos: readonly SiloDescriptor[]): boolean => partSilos(silos).some((s) => s.state === 'disabled')

// `refused`: this session may not read the apps (they are the owner's) — it
// gets the two places it can use. One that does not run leads to its page,
// where Start and what went wrong are, never to a frame with nothing behind.
export function railEntries(silos: readonly SiloDescriptor[], given: AppsGiven | null, refused: boolean): RailEntry[] {
  // Silos' own apps come first, read from their silo
  const parts = partSilos(silos)
    .filter((s) => s.state !== 'disabled')
    .map((s): RailEntry => ({
      id: s.id,
      kind: 'app',
      name: s.part!.name,
      part: s.part!.path,
      page: routeToState(s.part!.path).page,
      state: given?.apps.find((a) => a.silo === s.id && a.part !== undefined)?.state ?? null,
      newer: null,
    }))
  const own = [place('home', 'home', 'Home', null), ...parts]
  if (refused) return own
  const here = listed(given?.apps ?? [])
  // an app every place of which is retired has left the rail
  const gone = (silo: string, app: string): boolean => {
    const its = (given?.apps ?? []).filter((x) => !x.part && x.silo === silo && x.app === app)
    return its.length > 0 && listed(its).length === 0
  }
  const apps = withDoors(silos).flatMap((s) =>
    (s.doors ?? [])
      .filter((d) => !gone(s.id, d.app))
      .map((d): RailEntry => {
        const mine = here.filter((a) => a.door && a.silo === s.id && a.app === d.app)
        // every place of it, a door or none: one that fails is not hidden by one that runs
        const places = here.filter((x) => !x.part && x.silo === s.id && x.app === d.app)
        // no place left with a door: the place it still has
        const a = mine.find(opens) ?? mine[0] ?? places[0]
        const frame = given === null || (a !== undefined && opens(a))
        const trouble = places
          .filter((x) => x.state === 'failed' || x.state === 'unhealthy')
          .map((x) => `${x.state === 'failed' ? 'failed' : 'not answering'}${places.length > 1 ? ` on ${x.where}` : ''}`)
          .join(', ')
        return {
          ...(trouble !== '' ? { trouble } : {}),
          id: `app-${s.id}-${d.app}`,
          kind: 'app',
          name: a?.name ?? siloName(s),
          page: frame ? { kind: 'app', silo: s.id, app: d.app } : { kind: 'silo', id: s.id, ...(a ? { recordKey: `platform/${a.id}` } : {}) },
          state: given === null ? null : (a?.state ?? 'absent'),
          newer: a?.availableVersion ?? null,
        }
      }),
  )
  return [...own, ...apps, place('add', 'add', 'Add', { kind: 'add' }), place('settings', 'settings', 'Settings', { kind: 'settings' })]
}

// a place INSIDE the Console: not Home, not an app nor that app's own page,
// not Settings (the rail has a door of its own to it)
export function inConsole(page: Page, silos: readonly SiloDescriptor[]): boolean {
  if (page === null || page.kind === 'app' || page.kind === 'add' || page.kind === 'settings') return false
  return !(page.kind === 'silo' && (withDoors(silos).some((s) => s.id === page.id) || partSilos(silos).some((s) => s.id === page.id)))
}

// the sections of Settings that are the Console's (SettingsPage draws them
// under its name, only while it is on)
export const CONSOLE_SETTINGS: readonly { id: SettingsTab; label: string }[] = [
  { id: 'engines', label: 'Engines' },
  { id: 'territory', label: 'Territory' },
  { id: 'archived', label: 'Archived agents' },
  { id: 'memories', label: 'Memories' },
  { id: 'skills', label: 'Skills' },
  { id: 'maintenance', label: 'Maintenance' },
]

// a page that answers «the Console is off» while it is: every place inside
// it and its sections of Settings. What Silos shares (the vault) and the
// silos' own pages stay.
export function goesOffWithConsole(page: Page, silos: readonly SiloDescriptor[]): boolean {
  if (page?.kind === 'settings') return CONSOLE_SETTINGS.some((t) => t.id === settingsSection(page.tab))
  return inConsole(page, silos) && page!.kind !== 'vault' && page!.kind !== 'silo'
}

// the entry the owner is in, by id
export function railCurrent(page: Page, silos: readonly SiloDescriptor[]): string {
  if (page === null) return 'home'
  if (page.kind === 'settings') return 'settings'
  if (page.kind === 'add') return 'add'
  if (page.kind === 'app') return `app-${page.silo}-${page.app}`
  const console_ = partSilos(silos)[0]?.id ?? 'console'
  if (page.kind === 'silo' && !inConsole(page, silos)) {
    if (partSilos(silos).some((s) => s.id === page.id)) return page.id
    // the app of the instance whose page this is (`platform/<silo>~<app>~<target>`)
    const app = page.recordKey?.startsWith('platform/') ? page.recordKey.split('~')[1] : undefined
    return `app-${page.id}-${app ?? silos.find((s) => s.id === page.id)?.doors?.[0]?.app ?? ''}`
  }
  return console_
}

// the app whose page the owner is on, as its panel reads it (AppPanel): the
// one that opens there, else the one of this machine. null anywhere else.
export function panelApp(page: Page, given: AppsGiven | null): AppGiven | null {
  if (page?.kind !== 'app') return null
  const mine = (given?.apps ?? []).filter((a) => a.door && a.silo === page.silo && a.app === page.app)
  return mine.find(opens) ?? mine[0] ?? null
}

// the conversations sidebar is the Console's column: only a place inside the
// Console has it. Home, Add, Settings, an app's frame and its own pages take
// the whole width.
export const hasSidebar = (page: Page, silos: readonly SiloDescriptor[]): boolean => inConsole(page, silos) && !consoleOff(silos)

// ── the last place inside the Console, this browser session ───────────────
const LAST = 'silos.lastConsole'
/** `newChat`: which new chat, for they all share /agent/<id>/new (viewKeyOf) */
export interface ConsolePlace {
  route: string
  newChat?: string
}

export function rememberConsole(at: ConsolePlace): void {
  try {
    sessionStorage.setItem(LAST, JSON.stringify(at))
  } catch {
    /* private mode: the start page */
  }
}
export function lastConsole(silos: readonly SiloDescriptor[]): ConsolePlace | null {
  try {
    const at = JSON.parse(sessionStorage.getItem(LAST) ?? 'null') as Partial<ConsolePlace> | null
    if (typeof at?.route !== 'string' || !inConsole(routeToState(at.route).page, silos)) return null
    return { route: at.route, ...(typeof at.newChat === 'string' ? { newChat: at.newChat } : {}) }
  } catch {
    return null
  }
}

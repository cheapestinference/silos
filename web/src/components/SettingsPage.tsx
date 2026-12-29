// SettingsPage.tsx — the platform's settings, reached from the Sidebar
// footer's ⚙ Settings (always visible, not a data preset). One shell: a
// vertical, GROUPED nav on the left (the same terracotta left accent the
// Sidebar uses for the open item, so selection reads the same everywhere)
// and ONE content column on the right that every section shares (Page →
// Section → SettingRow). On phones the nav folds into a horizontally
// scrolling row of pills above the content. The open section IS the URL's
// (/settings/<tab>): every door elsewhere names its tab.
//
// The tabs group by what each thing IS (one house per thing,
// edited where it is shown; a tab is never «the rest» or «configuration»):
//   Silos     Access · People · Accounts & providers · Projects · Silos ·
//             Notifications · Appearance · Maintenance · About
//   Console   Engines · Territory · Archived agents · Memories · Skills
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, Moon, Sun } from 'lucide-react'
import { useStore, TERMINAL_FONT_DEFAULT, TERMINAL_FONT_MIN, TERMINAL_FONT_MAX, type SettingsTab } from '../store'
import { api } from '../lib/api'
import { fetchAuthConfig, getGoogleIdentity, signOutEverywhere } from '../lib/auth'
import { useDarkMode } from './Sidebar'
import { SCROLL_ROW, useScrollRow } from './HeaderTabs'
import { PageHeader } from './PageHeader'
import { NotificationsTab } from './NotificationsTab'
import { ProvidersTab } from './ProvidersTab'
import { SessionsMaintenance } from './settings/SessionsMaintenance'
import { TrashedFiles } from './settings/TrashedFiles'
import { EnginesTab } from './settings/Engines'
import { MemoriesTab } from './settings/Memories'
import { Page, QUIET_BTN, Section, SettingRow, SubnavContext, UpgradeSelect, type SubnavApi, type UpgradeMode } from './settings/primitives'
import { MASTER_ID } from '../lib/constants'
import { SkillsCatalogTab } from './SkillsInventory'
import { settingsSection } from '../lib/routes'
import { CONSOLE_SETTINGS, consoleOff } from '../lib/rail'
import { descriptorIn, useHarnessDescriptors } from '../lib/harnesses'
import { TerritorySection } from './settings/Territory'
import { TrustedProxyRow } from './settings/TrustedProxy'
import { PeopleTab } from './settings/People'
import { ProjectsTab } from './settings/Projects'
import { LookRows } from './settings/Look'
import { SilosPage } from './silo/SilosPage'
import type { AgentSummary, HarnessDescriptor, SilosUpdate } from '../lib/types'
import { missionLine } from '../lib/mission'

// the nav's groups say WHOSE a section is: the server's (who opens it, the
// accounts and apps it holds, how it looks and is kept up), or the Console's —
// what its agents run on, may reach and remember.
const GROUPS: { label: string; tabs: { id: SettingsTab; label: string }[] }[] = [
  {
    label: 'Silos',
    tabs: [
      { id: 'access', label: 'Access' },
      { id: 'people', label: 'People' },
      { id: 'accounts', label: 'Accounts & providers' },
      { id: 'projects', label: 'Projects' },
      { id: 'silos', label: 'Silos' },
      { id: 'notifications', label: 'Notifications' },
      { id: 'appearance', label: 'Appearance' },
      { id: 'about', label: 'About' },
    ],
  },
  { label: 'Console', tabs: [...CONSOLE_SETTINGS] },
]

// the catalog sections are two-pane (list + detail) and the ledger wants
// the whole height; every other section is a single reading column.
const FULL_BLEED: ReadonlySet<SettingsTab> = new Set<SettingsTab>(['memories', 'skills', 'maintenance'])

// the sections made of several independent parts: one part on screen at a
// time, the parts listed under the section in the spine (settings/primitives
// — a part announces itself by its title). Every other section is one page.
const WITH_PARTS: ReadonlySet<SettingsTab> = new Set<SettingsTab>(['engines'])

function Identity({ letter, photo, name, email }: { letter: string; photo?: string | null; name: string; email?: string | null }) {
  return (
    <div className="flex items-center gap-3">
      {photo ? (
        <img src={photo} alt="" referrerPolicy="no-referrer" className="h-10 w-10 shrink-0 rounded-full" />
      ) : (
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-terracotta-soft font-display text-sm text-terracotta-strong">
          {letter}
        </div>
      )}
      <div className="min-w-0">
        <p className="truncate text-sm text-ink">{name}</p>
        {email ? <p className="truncate text-xs">{email}</p> : null}
      </div>
    </div>
  )
}

// Access — who can open this Silos. Google login is opt-in (Silos ID: the
// server's SILOS_ID_URL, in its environment or <data dir>/server.env): with
// it on, visits from elsewhere sign in with Google and
// this browser's identity is shown with a discreet sign out (clears the
// local token and identity, revokes the session on the server, reloads —
// AuthGate shows the login screen again). The identity only exists after a
// login the server verified (consumeSilosIdLanding in lib/auth.ts). The machine's
// Claude login is NOT here: it is an account the agents run on (Accounts &
// providers › This machine).
function AccessTab() {
  const [identity] = useState(() => getGoogleIdentity())
  const [signingOut, setSigningOut] = useState(false)
  const [google, setGoogle] = useState<boolean | null>(null)
  useEffect(() => {
    let cancelled = false
    Promise.resolve(fetchAuthConfig())
      .then((c) => {
        if (!cancelled) setGoogle(c?.enabled === true)
      })
      .catch(() => {
        if (!cancelled) setGoogle(null)
      })
    return () => {
      cancelled = true
    }
  }, [])
  const local = typeof window !== 'undefined' && ['127.0.0.1', 'localhost', '[::1]'].includes(window.location.hostname)
  return (
    <Page>
      <Section
        title="Access"
        description={
          google
            ? 'Visits from other machines sign in with Google; only the emails this server allows get in. On this machine Silos opens without it.'
            : 'Silos opens on this machine. Remote sign-in, for visits from elsewhere, is off.'
        }
      >
        {identity ? (
          <SettingRow
            label={
              <Identity
                letter={(identity.name ?? identity.email).slice(0, 1).toUpperCase()}
                photo={identity.photo}
                name={identity.name ?? identity.email}
                email={identity.email}
              />
            }
          >
            <button
              type="button"
              disabled={signingOut}
              onClick={() => {
                setSigningOut(true)
                void signOutEverywhere()
              }}
              className={QUIET_BTN}
            >
              {signingOut ? 'Signing out…' : 'Sign out'}
            </button>
          </SettingRow>
        ) : (
          <SettingRow
            label="This browser"
            hint={local ? 'On this machine — no sign-in needed.' : google ? 'Not signed in with Google.' : 'Opened with the server’s token.'}
          />
        )}
        {google === false ? (
          <div data-testid="remote-signin-steps" className="border-t border-line py-4 text-[13px] leading-relaxed text-ink-2">
            <p className="font-medium text-ink">Turn on remote sign-in</p>
            <ol className="mt-1 list-decimal pl-5">
              <li>
                Add these two lines to the file <code className="font-mono text-[12px]">server.env</code> in Silos’ data folder, with your own address:
              </li>
            </ol>
            <pre className="my-2 ml-5 overflow-x-auto rounded-lg border border-line bg-panel px-3 py-2 font-mono text-[11.5px] text-ink">
              {'SILOS_ID_URL=https://auth.silosplatform.com\nSILOS_OWNER_EMAIL=you@example.com'}
            </pre>
            <ol start={2} className="list-decimal pl-5">
              <li>Restart Silos. You then sign in with Google from another machine, at the address this server is published on.</li>
            </ol>
          </div>
        ) : null}
        <TrustedProxyRow signIn={google === true} />
      </Section>
    </Page>
  )
}

// An engine console's colours (ui.consoleColours; its own pref,
// prefs.consoleTheme[<engine id>]): like the Claude console, it follows
// Silos' light/dark by default (OpenCode: server console-theme.ts, its
// `system` theme over a pane styled with Silos' colours); or the engine's own
// theme, changed the way ui.consoleColoursHint says. A console keeps the
// colours it was born with — the ↻ in its banner applies a change.
function ConsoleColours({ descriptor }: { descriptor: HarnessDescriptor }) {
  const label = descriptor.label
  const [value, setValue] = useState<'silos' | 'own' | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    Promise.resolve(api.prefs())
      .then((p) => {
        if (!cancelled) setValue(p?.consoleTheme?.[descriptor.id] ?? 'silos')
      })
      .catch(() => {
        if (!cancelled) setValue('silos')
      })
    return () => {
      cancelled = true
    }
  }, [descriptor.id])
  async function choose(v: 'silos' | 'own'): Promise<void> {
    const before = value
    setValue(v)
    setError(null)
    try {
      await api.patchPrefsConsoleTheme(descriptor.id, v)
    } catch (e) {
      setValue(before)
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const opt = (v: 'silos' | 'own', text: string) => (
    <label className="flex cursor-pointer items-center gap-1.5 text-xs text-ink-2 has-[:checked]:text-ink">
      <input
        type="radio"
        name={`${descriptor.id}-console-theme`}
        checked={value === v}
        onChange={() => void choose(v)}
        className="h-3.5 w-3.5 accent-terracotta"
      />
      {text}
    </label>
  )
  return (
    <SettingRow
      label={`${label} console colours`}
      hint={
        <>
          <span className="block">
            {value === 'own'
              ? descriptor.ui.consoleColoursHint
                ? `${label}’s own theme — ${descriptor.ui.consoleColoursHint}.`
                : `${label}’s own theme.`
              : 'Light or dark with Silos, like the Claude console.'}{' '}
            An open console keeps its colours until you restart it (↻).
          </span>
          {error ? <span className="block text-terracotta-strong">{error}</span> : null}
        </>
      }
    >
      {value === null ? null : (
        <div role="radiogroup" aria-label={`${label} console colours`} className="flex items-center gap-3">
          {opt('silos', 'Follow Silos')}
          {opt('own', `${label}’s own`)}
        </div>
      )}
    </SettingRow>
  )
}

// Appearance — how Silos and its consoles look: light or dark, the look
// (theme + accent, settings/Look.tsx), the consoles'
// text size, and the colours of every installed engine whose console has its
// own (ui.consoleColours).
function AppearanceTab() {
  const [dark, toggle] = useDarkMode()
  const fontSize = useStore((s) => s.terminalFontSize)
  const setFontSize = useStore((s) => s.setTerminalFontSize)
  const descriptors = useHarnessDescriptors()
  const [installed, setInstalled] = useState<string[]>([])
  useEffect(() => {
    let cancelled = false
    Promise.resolve(api.harness())
      .then((h) => {
        if (!cancelled) setInstalled((h?.others ?? []).filter((o) => o.version !== null).map((o) => o.harness))
      })
      .catch(() => {
        /* no engine rows: nothing more to colour */
      })
    return () => {
      cancelled = true
    }
  }, [])
  const coloured = installed.map((id) => descriptorIn(descriptors, id)).filter((d) => d.ui.consoleColours)
  return (
    <Page>
      <Section title="Appearance">
        <SettingRow label="Light or dark" hint={`Follows your system until you pick one. Now ${dark ? 'dark' : 'light'}.`}>
          <button type="button" onClick={toggle} className={`flex items-center gap-1.5 ${QUIET_BTN}`}>
            {dark ? <Sun size={13} /> : <Moon size={13} />}
            {dark ? 'Switch to light theme' : 'Switch to dark theme'}
          </button>
        </SettingRow>
        <LookRows dark={dark} />
        <SettingRow
          label="Console text size"
          hint={`The real console and the terminal tabs. Open panes follow at once. ${fontSize === TERMINAL_FONT_DEFAULT ? 'Default.' : `Default is ${TERMINAL_FONT_DEFAULT}.`}`}
        >
          <div className="flex items-center gap-1.5" role="group" aria-label="Console text size">
            <button
              type="button"
              onClick={() => setFontSize(fontSize - 1)}
              disabled={fontSize <= TERMINAL_FONT_MIN}
              className={`${QUIET_BTN} px-2 tabular-nums`}
              aria-label="Smaller console text"
            >
              A−
            </button>
            <span className="min-w-[3.5ch] text-center font-mono text-xs tabular-nums text-ink" aria-live="polite">
              {fontSize}px
            </span>
            <button
              type="button"
              onClick={() => setFontSize(fontSize + 1)}
              disabled={fontSize >= TERMINAL_FONT_MAX}
              className={`${QUIET_BTN} px-2 tabular-nums`}
              aria-label="Larger console text"
            >
              A+
            </button>
            {fontSize !== TERMINAL_FONT_DEFAULT ? (
              <button
                type="button"
                onClick={() => setFontSize(TERMINAL_FONT_DEFAULT)}
                className="ml-1 text-xs text-ink-2 underline-offset-2 hover:text-ink hover:underline"
              >
                Reset
              </button>
            ) : null}
          </div>
        </SettingRow>
        {coloured.map((d) => (
          <ConsoleColours key={d.id} descriptor={d} />
        ))}
      </Section>
    </Page>
  )
}

// Archived agents — what used to be the Sidebar footer's "Archived"
// accordion: out of the sidebar, conversations kept, one Restore each. The
// same refetch-on-churn criterion as the Sidebar's archived agents: a
// signal derived from id+archived, not the raw `agents` array.
function ArchivedTab() {
  const loadOverview = useStore((s) => s.loadOverview)
  const agents = useStore((s) => s.agents)
  const [list, setList] = useState<AgentSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function load(): Promise<void> {
    const all = await api.agents.list(true)
    setList(all.filter((a) => a.archived && a.id !== MASTER_ID))
  }

  const agentsSignal = agents.map((a) => `${a.id}:${a.archived ? 1 : 0}`).join(',')
  useEffect(() => {
    void load()
  }, [agentsSignal])

  async function restore(id: string): Promise<void> {
    setError(null)
    try {
      await api.agents.unarchive(id)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      return
    }
    await Promise.all([load(), loadOverview()])
  }

  return (
    <Page>
      <Section
        title={`Archived agents${list !== null && list.length > 0 ? ` (${list.length})` : ''}`}
        description="Out of the sidebar, conversations kept. Restore brings one back where it was."
      >
        {error ? (
          <p role="alert" className="text-xs text-terracotta-strong">
            {error}
          </p>
        ) : null}
        {list === null ? (
          <p>Loading…</p>
        ) : list.length === 0 ? (
          <p>No archived agents.</p>
        ) : (
          <ul role="list">
            {list.map((a) => (
              <li key={a.id}>
                <SettingRow
                  label={
                    <span className="truncate">
                      {a.emoji} {a.name}
                    </span>
                  }
                  hint={missionLine(a) || undefined}
                >
                  <button type="button" onClick={() => void restore(a.id)} className={QUIET_BTN}>
                    Restore
                  </button>
                </SettingRow>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </Page>
  )
}

// Muted folders, folded under the Sessions ledger: the folders Silos never
// lists. Read-only — changing the list live would require re-filtering the
// index already built in memory (SessionIndex/watcher receive it at
// startup, see server/src/index.ts); ~/.silos/muted.json is edited by hand
// and Silos restarted.
function MutedFolders() {
  const [muted, setMuted] = useState<string[] | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let cancelled = false
    Promise.resolve(api.muted())
      .then((m) => {
        if (!cancelled) setMuted(m ?? [])
      })
      .catch(() => {
        if (!cancelled) setMuted([])
      })
    return () => {
      cancelled = true
    }
  }, [])
  if (muted === null) return null
  return (
    <div className="mt-2 text-[12px] text-ink-2" data-testid="muted-folders">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex items-center gap-1 text-left hover:text-ink">
        <ChevronRight size={12} aria-hidden="true" className={`shrink-0 transition-transform duration-150 ${open ? 'rotate-90' : ''}`} />
        {muted.length === 0 ? 'No muted folders' : `${muted.length} muted ${muted.length === 1 ? 'folder' : 'folders'}`} — never listed, never counted
      </button>
      {open ? (
        <div className="mt-1.5 pl-4">
          {muted.length > 0 ? (
            <ul className="space-y-0.5 font-mono text-[11px] text-ink">
              {muted.map((m) => (
                <li key={m} className="truncate" title={m}>
                  {m}
                </li>
              ))}
            </ul>
          ) : null}
          <p className="mt-1 max-w-prose leading-relaxed">
            Edit <code className="font-mono text-[11px] text-ink">~/.silos/muted.json</code> and restart Silos to change it. Sessions under a system temp
            directory are left out too — test harnesses and scratch runs.
          </p>
        </div>
      ) : null}
    </div>
  )
}

function AboutTab() {
  // this install's version against the published one (server update-check.ts,
  // asked at most daily; latest null = unknown: offline, or checks are off)
  // and its upgrade switch (self-update.ts): auto only where Silos can take
  // a release itself — elsewhere the switch leaves auto out and says how
  const [update, setUpdate] = useState<SilosUpdate | null>(null)
  const [switchError, setSwitchError] = useState<string | null>(null)
  useEffect(() => {
    void Promise.resolve(api.update?.())
      .then((u) => {
        if (u) setUpdate(u)
      })
      .catch(() => {})
  }, [])
  const sw = update?.switch
  async function changeMode(mode: UpgradeMode): Promise<void> {
    setSwitchError(null)
    try {
      const next = await api.setUpdateSwitch(mode)
      setUpdate((u) => (u ? { ...u, switch: next } : u))
    } catch (err) {
      setSwitchError(err instanceof Error ? err.message : String(err))
    }
  }
  const words: Partial<Record<UpgradeMode, string>> = { manual: 'Home says when one is out', pinned: 'stays on this version' }
  if (sw?.offers.includes('auto')) words.auto = 'Silos updates itself'
  return (
    <Page>
      <Section title="About">
        <SettingRow label={update ? `Silos ${update.installed}` : 'Silos'} hint={typeof window !== 'undefined' ? window.location.host : '127.0.0.1:3210'} />
        {update ? (
          update.newer && update.latest !== null ? (
            <SettingRow label={`Silos ${update.latest} is out`} hint={`Update this install: ${update.how}`} />
          ) : (
            <SettingRow
              label={update.latest !== null ? 'Up to date' : 'Updates'}
              hint={update.latest !== null ? `${update.latest} is the newest published version` : `When one is out: ${update.how}`}
            />
          )
        ) : null}
        {sw ? (
          <SettingRow
            label="New versions"
            hint={
              <>
                {sw.mode === 'auto' ? (
                  <span className="block">Silos installs a new release and restarts on it; a release that does not come up is put back and said on Home.</span>
                ) : null}
                {sw.autoRefusal ? <span className="block">Not automatic here: {sw.autoRefusal}.</span> : null}
                {sw.last ? (
                  <span className="block">
                    Last automatic update: {sw.last.from} → {sw.last.to}
                    {sw.last.ok ? '' : ' — it did not come up, still on ' + sw.last.from}.
                  </span>
                ) : null}
                {switchError ? <span className="block text-terracotta-strong">{switchError}</span> : null}
              </>
            }
          >
            <UpgradeSelect label="Silos updates" testId="silos-upgrades" value={sw.mode} words={words} onChange={(m) => void changeMode(m)} />
          </SettingRow>
        ) : null}
      </Section>
    </Page>
  )
}

export function SettingsPage() {
  const page = useStore((s) => s.page)
  const changePage = useStore((s) => s.changePage)
  // the painted section IS the URL's: derived from `page`, never a local
  // copy — a copy kept the previous section when the footer ⚙ / ⌘K
  // «Settings» navigated to a bare /settings.
  const tab: SettingsTab = settingsSection(page?.kind === 'settings' ? page.tab : undefined)
  // the Console's sections are there only while it is on
  const off = consoleOff(useStore((s) => s.silos))
  const groups = off ? GROUPS.filter((g) => g.label !== 'Console') : GROUPS
  // every section has its URL (/settings/<tab>): a click
  // NAVIGATES, so the address bar, ⌘K, reload and back/forward all agree.
  const openTab = (t: SettingsTab): void => changePage({ kind: 'settings', tab: t })

  // The open section's parts: announced by the parts themselves (title →
  // id), ordered as they stand in the pane (a part that arrives late — an
  // engine read from the server — takes its place, not the end of the list).
  const hasParts = WITH_PARTS.has(tab)
  const pane = useRef<HTMLDivElement>(null)
  const [titles, setTitles] = useState<ReadonlyMap<string, string>>(new Map())
  const [order, setOrder] = useState<readonly string[]>([])
  // no reset when the section changes: a part takes itself back when it
  // unmounts, and a reset here would run after the new parts announced themselves
  const register = useCallback((id: string, title: string): (() => void) => {
    setTitles((m) => (m.get(id) === title ? m : new Map(m).set(id, title)))
    return () =>
      setTitles((m) => {
        if (!m.has(id)) return m
        const n = new Map(m)
        n.delete(id)
        return n
      })
  }, [])
  useLayoutEffect(() => {
    if (!hasParts) return
    const ids = [...(pane.current?.querySelectorAll<HTMLElement>('[data-subsection]') ?? [])]
      .map((e) => e.dataset.subsection!)
      .filter((id, i, all) => titles.has(id) && all.indexOf(id) === i)
    setOrder((prev) => (prev.length === ids.length && prev.every((x, i) => x === ids[i]) ? prev : ids))
  }, [hasParts, titles])
  const wanted = page?.kind === 'settings' ? page.section : undefined
  // the address's part when it exists, else the first: a section's bare
  // address (every door elsewhere) opens on its first part
  const activePart = !hasParts ? null : wanted !== undefined && order.includes(wanted) ? wanted : (order[0] ?? null)
  const subnav = useMemo<SubnavApi | null>(() => (hasParts ? { active: activePart, register } : null), [hasParts, activePart, register])
  const openPart = (id: string): void => changePage({ kind: 'settings', tab, section: id })
  const parts = hasParts && order.length > 1 ? order.map((id) => ({ id, title: titles.get(id) ?? id })) : []
  const partsRow = useScrollRow<HTMLElement>('[aria-current="true"]', [activePart, parts.length])

  // Every per-provider model list (ui.models 'provider-model' — today
  // OpenCode's) is refreshed when Settings opens: `opencode
  // models` is cheap and the agent form reads the cache. Best effort — not
  // installed (502) leaves the cache as it was. Once per engine per mount:
  // the effect follows the list, so an engine that arrives with
  // /api/harnesses after mount is refreshed too, and none twice.
  const descriptors = useHarnessDescriptors()
  const refreshed = useRef(new Set<string>())
  useEffect(() => {
    for (const d of descriptors) {
      if (d.ui.models !== 'provider-model' || refreshed.current.has(d.id)) continue
      refreshed.current.add(d.id)
      Promise.resolve(api.refreshModels(d.id)).catch(() => {})
    }
  }, [descriptors])

  const fullBleed = FULL_BLEED.has(tab)
  // a phone's row of pills: the open one in view, a cut one fading out
  const spine = useScrollRow<HTMLElement>('[aria-current="true"]', [tab])

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      {/* the common band — the platform's settings name
          themselves like every root page, with the same rows (title + one
          line). The open section is the spine's to say, not repeated here. */}
      <PageHeader
        testId="settings-header"
        title="Settings"
        facts={
          <span className="min-w-0 max-md:whitespace-normal md:truncate">
            {off ? 'What belongs to this machine' : 'What belongs to this machine, and what belongs to the Console'}
          </span>
        }
      />
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* the spine: grouped sections. Phones get the same buttons as one
            scrolling row (group names hidden); from md up, a column with the
            group names and the Sidebar's terracotta left accent on the
            open section. */}
        <div className="shrink-0 border-b border-line px-3 py-2 md:w-48 md:overflow-y-auto md:border-b-0 md:border-r md:px-2 md:py-3 lg:w-56">
          <nav {...spine} aria-label="Settings sections" className={`flex gap-1 md:flex-col md:gap-0 ${SCROLL_ROW}`}>
            {groups.map((g) => (
              <div key={g.label} className="flex shrink-0 gap-1 md:block md:pb-3">
                <div className="hidden px-3 pb-1 pt-1 font-display text-[15px] text-ink md:block">{g.label}</div>
                {g.tabs
                  .map((t) => {
                    const current = tab === t.id
                    return (
                      <button
                        key={t.id}
                        type="button"
                        aria-current={current ? 'true' : undefined}
                        onClick={() => openTab(t.id)}
                        className={`relative shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-left text-[13px] transition-colors duration-150 md:flex md:w-full md:rounded-md md:py-[5px] ${
                          current
                            ? 'bg-panel font-medium text-ink md:bg-transparent md:before:absolute md:before:bottom-1 md:before:left-0 md:before:top-1 md:before:w-0.5 md:before:rounded-full md:before:bg-terracotta'
                            : 'text-ink-2 hover:text-ink md:hover:bg-canvas/60'
                        }`}
                      >
                        {t.label}
                      </button>
                    )
                  })
                  .flatMap((button, i) => {
                    // the open section's parts, nested under it (a column only:
                    // a phone gets them as their own row, below)
                    const t = g.tabs[i]!
                    if (tab !== t.id || parts.length === 0) return [button]
                    return [
                      button,
                      <div key={`${t.id}-parts`} data-testid="settings-parts" className="hidden pb-1 md:block">
                        {parts.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            aria-current={activePart === p.id ? 'true' : undefined}
                            onClick={() => openPart(p.id)}
                            className={`flex w-full rounded-md py-[3px] pl-6 pr-3 text-left text-[12.5px] leading-snug transition-colors duration-150 ${activePart === p.id ? 'font-medium text-ink' : 'text-ink-2 hover:bg-canvas/60 hover:text-ink'}`}
                          >
                            {p.title}
                          </button>
                        ))}
                      </div>,
                    ]
                  })}
              </div>
            ))}
          </nav>
        </div>
        <SubnavContext.Provider value={subnav}>
          <div ref={pane} className={`relative min-h-0 flex-1 ${fullBleed ? 'flex flex-col overflow-hidden' : 'overflow-y-auto'}`}>
            {/* a phone: the open section's parts as their own row, over the part */}
            {parts.length > 0 ? (
              <nav
                {...partsRow}
                aria-label="Parts of this section"
                className={`sticky top-0 z-10 flex gap-1 border-b border-line bg-canvas px-3 py-2 md:hidden ${SCROLL_ROW}`}
              >
                {parts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-current={activePart === p.id ? 'true' : undefined}
                    onClick={() => openPart(p.id)}
                    className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-[12.5px] transition-colors duration-150 ${activePart === p.id ? 'bg-panel font-medium text-ink' : 'text-ink-2 hover:text-ink'}`}
                  >
                    {p.title}
                  </button>
                ))}
              </nav>
            ) : null}
            {tab === 'access' ? <AccessTab /> : null}
            {tab === 'people' ? <PeopleTab /> : null}
            {tab === 'projects' ? <ProjectsTab /> : null}
            {tab === 'appearance' ? <AppearanceTab /> : null}
            {tab === 'notifications' ? <NotificationsTab /> : null}
            {tab === 'accounts' ? (
              <Page>
                <ProvidersTab />
              </Page>
            ) : null}
            {tab === 'engines' ? <EnginesTab /> : null}
            {tab === 'territory' ? (
              <Page>
                <TerritorySection />
              </Page>
            ) : null}
            {tab === 'archived' ? <ArchivedTab /> : null}
            {tab === 'memories' ? <MemoriesTab /> : null}
            {tab === 'skills' ? <SkillsCatalogTab /> : null}
            {tab === 'silos' ? <SilosPage /> : null}
            {tab === 'maintenance' ? (
              <SessionsMaintenance
                aside={
                  <>
                    <MutedFolders />
                    <TrashedFiles />
                  </>
                }
              />
            ) : null}
            {tab === 'about' ? <AboutTab /> : null}
          </div>
        </SubnavContext.Provider>
      </div>
    </div>
  )
}

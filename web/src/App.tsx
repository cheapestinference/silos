import { AppFramePage } from './components/silo/AppFramePage'
import { AddAppHost } from './components/AddAppSheet'
import { UpdateAppHost } from './components/UpdateAppSheet'
import { AddPage } from './components/AddPage'
import { AppRail } from './components/AppRail'
import { FileViewerHost } from './components/FileViewerHost'
import { useEffect } from 'react'
import { useStore } from './store'
import { hasSidebar, withDoors, consoleOff, goesOffWithConsole } from './lib/rail'
import { ConsoleOff } from './components/ConsoleOff'
import { useMinWidth } from './hooks/useMinWidth'
import { landOnGate, leaveIfSignedOut } from './lib/auth'
import { WsClient } from './lib/ws'
import { connectRouter, restoreFromUrl } from './lib/router'
import { Sidebar } from './components/Sidebar'
import { AgentPage } from './components/AgentPage'
import { ProjectPage } from './components/ProjectPage'
import { SettingsPage } from './components/SettingsPage'
import { AutomationsPage } from './components/AutomationsPage'
import { AutomationsListPage } from './components/AutomationsListPage'
import { UsagePage } from './components/UsagePage'
import { BackgroundPage } from './components/BackgroundPage'
import { TasksView } from './components/tasks/TasksView'
import { TaskPage } from './components/tasks/TaskPage'
import { MapPage } from './components/MapPage'
import { FilesPage } from './components/FilesPage'
import { SystemPage } from './components/system/SystemPage'
import { VaultPage } from './components/VaultPage'
import { SiloPage } from './components/silo/SiloPage'
import { Welcome } from './components/Welcome'
import { firstRun } from './lib/first-run'
import { HomePage } from './components/home/HomePage'
import { Home } from './components/home/Home'
import { AgentModal } from './components/AgentModal'
import { NewProjectModal } from './components/NewProjectModal'
import { CreateSkillDialog } from './components/CreateSkillDialog'
import { ShortcutsOverlay } from './components/ShortcutsOverlay'
import { CommandPalette } from './components/CommandPalette'
import { SessionModal } from './components/SessionModal'
import { ErrorStrip } from './components/ErrorStrip'
import { ReconnectBand } from './components/ReconnectBand'
import { UpdateBand } from './components/UpdateBand'

// the main column's router — the active page decides what mounts there.
// AgentPage still resolves 'agent' AND null on its own (a cold start / the
// master's chat with no session) — see the `if (!agent)` inside
// AgentPage.tsx, not duplicated here.
function MainPane() {
  const page = useStore((s) => s.page)
  const agents = useStore((s) => s.agents)
  // first run: no real agents (only the master catch-all) and no sessions
  // anywhere → the cold-start pane becomes the welcome, until the first
  // agent exists. Never shows once the instance has any life in it.
  const welcomeSkipped = useStore((s) => s.welcomeSkipped)
  // an install with an app is not one: Home says what runs here. Until the
  // silos are read neither is painted, so Welcome never shows and goes
  const apps = useStore((s) => withDoors(s.silos).length)
  const silosRead = useStore((s) => s.siloOffers !== null)
  const silos = useStore((s) => s.silos)
  const off = consoleOff(silos)
  if (page === null && !welcomeSkipped && firstRun(agents, apps)) return silosRead ? <Welcome /> : null
  // the Console turned off: its pages say so — and none is painted before
  // the silos are read, so it never shows and goes
  if (goesOffWithConsole(page, silos)) {
    if (!silosRead) return null
    if (off) return <ConsoleOff />
  }
  // '/' is Home (docs/product.md, moment 0: what runs here, and on what);
  // the Console starts at /console. The master's cold-start chat lives at
  // /agent/master/new, not here.
  if (page === null) return <Home />
  if (page.kind === 'console') return <HomePage />
  if (page.kind === 'project') return <ProjectPage />
  if (page?.kind === 'settings') return <SettingsPage />
  if (page?.kind === 'automation') return <AutomationsPage />
  if (page?.kind === 'automations') return <AutomationsListPage />
  if (page?.kind === 'background') return <BackgroundPage />
  if (page?.kind === 'usage') return <UsagePage />
  if (page?.kind === 'tasks') return <TasksView />
  if (page?.kind === 'task')
    return <TaskPage key={`${page.plan}/${page.task}`} planKey={page.plan} taskId={page.task} from={page.from} give={page.give === true} />
  if (page?.kind === 'map') return <MapPage />
  if (page?.kind === 'system') return <SystemPage />
  if (page?.kind === 'files') return <FilesPage />
  if (page?.kind === 'vault') return <VaultPage sign={page.sign} entry={page.entry} add={page.add} />
  if (page?.kind === 'silo') return <SiloPage />
  if (page?.kind === 'add') return <AddPage />
  if (page?.kind === 'app') return <AppFramePage key={`${page.silo}/${page.app}`} silo={page.silo} app={page.app} />
  return <AgentPage />
}

export function App() {
  const page = useStore((s) => s.page)
  const error = useStore((s) => s.error)
  const mobileView = useStore((s) => s.mobileView)
  const unreadCount = useStore((s) => s.unreadAgentIds.size)
  // only the Console's pages carry its sidebar; on a phone the list is a screen
  // of its own, opened on purpose from any page
  const atDesk = useMinWidth('md')
  const silos = useStore((s) => s.silos)
  const off = consoleOff(silos)
  const sidebar = hasSidebar(page, silos) || (!atDesk && mobileView === 'list' && !off)

  // the tab badge: a '● ' prefix while there are finished turns the user
  // hasn't seen yet (see unreadAgentIds in store.ts). No Notification API
  // (zero permission prompts): only the tab title changes.
  useEffect(() => {
    document.title = (unreadCount > 0 ? '● ' : '') + 'Silos'
  }, [unreadCount])

  useEffect(() => {
    // connects the store⇄URL bridge right away (the subscription pushes
    // nothing until the user navigates) and, once the overview finishes
    // loading, restores the deep-link's state — it needs the agents/sessions
    // already in the store to resolve an id/session.
    const disconnectRouter = connectRouter()
    // the deep-link is restored once BOTH the overview and the automations
    // have loaded: overview brings agents/sessions (to resolve /agent/<id>/…)
    // and loadAutomations the list (to validate /automation/<id>). Both
    // catch their own failures except loadOverview, whose error must reach
    // the store; Promise.all doesn't reject over the others.
    void Promise.all([useStore.getState().loadOverview(), useStore.getState().loadAutomations()])
      .then(() => restoreFromUrl())
      .catch((e: unknown) => useStore.setState({ error: e instanceof Error ? e.message : String(e) }))
    // the projects menu's preferences — in parallel, never blocks boot
    // (loadPrefs already catches its own failures, see store.ts).
    void useStore.getState().loadPrefs()
    // the cockpit's honest model catalog — in parallel, same criterion.
    void useStore.getState().loadCatalog()
    // the engines the server registered — same criterion (the seed paints first).
    void useStore.getState().loadHarnesses()
    // auto-resume: pending resumes + providers (for the limit banner) — in
    // parallel, each catching its own failures.
    void useStore.getState().loadPendingResumes()
    void useStore.getState().loadProviders()
    // providers describe a login that changes OUTSIDE the app (`claude auth
    // login` re-points the machine's account): a tab that lives for days kept
    // naming the OLD subscription in every runs-on line. Re-read whenever the
    // owner comes back to the tab — one tiny GET, idempotent.
    const refreshProvidersOnReturn = (): void => {
      if (document.visibilityState === 'visible') void useStore.getState().loadProviders()
    }
    document.addEventListener('visibilitychange', refreshProvidersOnReturn)
    // the Silo Standard's registry — ⌘K and the rail read the descriptors;
    // best-effort and empty while nothing is installed (surface invisible).
    void useStore.getState().loadSilos()
    const ws = new WsClient((ev) => useStore.getState().applyWs(ev), {
      // resync: only when TRANSITIONING from reconnecting to connected
      // (not on the first successful connect()) — resync reloads the
      // overview + the open session and arms the active turn's watchdog,
      // which assumes there was a real drop.
      onStatus: (status) => {
        const previous = useStore.getState().connection
        useStore.setState({ connection: status })
        if (previous === 'reconnecting' && status === 'connected') void useStore.getState().resync()
      },
      onSignedOut: landOnGate,
      onRefused: () => {
        void leaveIfSignedOut()
      },
    })
    ws.connect()
    // the live clock: nowTick refreshes every 30s here (besides on every
    // 'session' event, see store.ts) so a "live" badge turns off on its own
    // once it crosses LIVE_MS even if that particular session never sends
    // another event (the "zombie live" bug).
    const liveClock = setInterval(() => useStore.setState({ nowTick: Date.now() }), 30_000)
    // a tap on a Silos notification (public/sw.js) while Silos is open: the
    // worker controls no page, so it says «open the Console» (where Needs you
    // is) and this page goes there
    const sw = 'serviceWorker' in navigator ? navigator.serviceWorker : null
    const onWorkerMessage = (e: MessageEvent): void => {
      if ((e.data as { silos?: unknown } | null)?.silos === 'open-console') useStore.getState().changePage({ kind: 'console' })
    }
    sw?.addEventListener('message', onWorkerMessage)
    sw?.startMessages()
    return () => {
      ws.close()
      clearInterval(liveClock)
      sw?.removeEventListener('message', onWorkerMessage)
      disconnectRouter()
      document.removeEventListener('visibilitychange', refreshProvidersOnReturn)
    }
  }, [])

  return (
    <div className="app-shell flex max-md:flex-col h-screen w-screen overflow-hidden bg-canvas text-ink">
      {/* the reconnection band, part of the system notices family — amber,
          mono, a subtle pulse, with "Reconnected" fading out on return (see
          ReconnectBand.tsx). */}
      <ReconnectBand />
      {/* its calm sibling: "this tab runs an older build — reload?" (see
          UpdateBand.tsx). Below the reconnect band in z so a drop wins. */}
      <UpdateBand />
      {/* the apps rail: a column at the far left, a phone's bottom bar */}
      <AppRail />
      <div className="flex min-h-0 min-w-0 flex-1">
        {sidebar ? <Sidebar /> : null}
        {/* below md, only one column is visible at a time, governed by
          mobileView ('list' | 'chat' — the unified sidebar absorbed the
          threads column); md:/lg: force flex regardless of the flag — it's
          inert from md up (CSS-gated by breakpoint).
          min-w-0: without it, a flex-1 <main> inside the root row keeps its
          default min-width:auto and grows to fit its widest inner content
          (e.g. a long conversation title in ConversationHeader, AgentPage.tsx)
          instead of letting THAT content truncate — the app-shell's
          overflow-hidden only clips visually, it doesn't prevent the real
          overflow (a real bug, visible on mobile with long titles). */}
        <main className={`${mobileView === 'chat' || off ? 'flex' : 'hidden'} md:flex min-w-0 flex-1 flex-col`}>
          <MainPane />
        </main>
      </div>
      <AgentModal />
      <NewProjectModal />
      <CreateSkillDialog />
      <ShortcutsOverlay />
      <CommandPalette />
      <SessionModal />
      <AddAppHost />
      <UpdateAppHost />
      <FileViewerHost />
      {error !== null ? <ErrorStrip /> : null}
    </div>
  )
}

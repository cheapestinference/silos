// Welcome.tsx — the first run (moment 3): a fresh install has no agent of
// its own and no sessions, and instead of an empty pane it asks ONE thing —
// «What do you want done?» — and «Start» makes the rest with every
// recommended value (an agent named FIRST_AGENT_NAME in a new project of
// its own, fenced to it, on the engine and sign-in this machine has) and
// gives it that sentence as its first task, opened as a conversation: the newcomer sees work
// before learning a noun. Only what cannot be defaulted is asked there —
// signing in, when the machine never did. «Set it up yourself» opens the
// tour instead, which walks the
// newcomer through short steps — its project (a new one by name, the
// folder it gets said under it), who (its first agent: a loose
// conversation is not offered, the «+» menu keeps it), the engine (only
// when this machine can run more than one), what it runs on, what a new
// project starts with («At start», only for an engine that declares
// classes), which silos — each saying in a line what the thing is. The
// project's name follows the agent's until typed. Every step starts on its recommended value and
// Create is live from the first one, so «a name + Create» is still the
// whole first run when nothing else matters (defaults are sent as absence).
// The rail on top names each step with what is picked in it: what Create
// will do is always in sight.
//
// Create applies, in order: the silo changes (a failure is said, never a
// stop), the starting set when it differs from Recommended (the same), then the agent — landing on its first minute (FirstMeeting).
// With an app to offer, the app comes first (AddAppSheet) and the question is
// the second way to begin.
// «Skip for now» makes nothing. It disappears on its own once an agent or
// a conversation exists (App.tsx's MainPane).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { Logo } from './Logo'
import { useStore } from '../store'
import { appsOnOffer, offerName } from '../lib/add-app'
import { whatItIs } from '../lib/apps'
import { consoleOff } from '../lib/rail'
import { AddButton } from './AppOffer'
import { api } from '../lib/api'
import { startFirstMeeting } from '../lib/first-meeting'
import { refreshTasks } from '../hooks/useTasks'
import { STANDING_PLAN } from '../lib/tasks'
import { surfaceOfAgent } from '../lib/give'
import { OpeningLine, useTaskOpen } from './tasks/TaskMode'
import { defaultHarnessId, descriptorOf, useHarnessDescriptors } from '../lib/harnesses'
import {
  agentPayloadExtras,
  engineOf,
  engineRows,
  siloOps,
  siloRows,
  tourSteps,
  withEngine,
  workedFolders,
  type SiloRow,
  type TourChoice,
} from '../lib/first-run'
import { keepsOut, PROJECT_NEW, TOUR_STEPS, type TourStep } from '../lib/new-agent'
import { classOn, startingSetPatch, type ChosenClass } from '../lib/starting-set'
import { providerLabel } from '../lib/providers'
import type { EngineCompat, ProviderView, StartingFacts } from '../lib/types'
import { birthPayload, birthProblems, birthReady, emptyBirth, knownProjects, projectName, type Birth } from '../lib/birth'
import { useProjectsFolder } from '../lib/projects-folder'
import { basename } from '../lib/routes'
import { fieldForError } from './AgentModal'
import { ProjectStep } from './welcome/ProjectStep'
import { WhoStep } from './welcome/WhoStep'
import { EngineStep } from './welcome/EngineStep'
import { RunsOnStep } from './welcome/RunsOnStep'
import { SilosStep } from './welcome/SilosStep'
import { AtStartStep } from './welcome/AtStartStep'

// the agent the one-question first run makes: renamed on its page
export const FIRST_AGENT_NAME = 'Assistant'
// the folders already worked in that the first run lists before «Show all»
const WORKED_SHOWN = 6

const errorAtProject = (error: string | null): boolean => error !== null && fieldForError(error) === 'project'
const engineRefusedId = (rows: readonly { id: string; usable: boolean }[], id: string): boolean => rows.some((r) => r.id === id && !r.usable)

// a call that may be unmocked or fail: its answer, or null
const soft = <T,>(f: () => Promise<T> | undefined): Promise<T | null> =>
  Promise.resolve()
    .then(f)
    .then((v) => v ?? null)
    .catch(() => null)

export function Welcome() {
  const loadOverview = useStore((s) => s.loadOverview)
  const descriptors = useHarnessDescriptors()
  const agents = useStore((s) => s.agents)
  const appOffers = appsOnOffer(useStore((s) => s.siloOffers))
  // with the Console off the first run offers apps alone: no agent is asked
  const off = consoleOff(useStore((s) => s.silos))
  const projectsFolder = useProjectsFolder()
  // the one question, or the tour («Set it up yourself»)
  const [mode, setMode] = useState<'ask' | 'tour'>('ask')
  const [ask, setAsk] = useState('')
  // beside apps the agent's question waits behind one line
  const [giving, setGiving] = useState(false)
  // the folders already worked in: all picked until one is unpicked
  const [picks, setPicks] = useState<Record<string, boolean>>({})
  const [refused, setRefused] = useState<Record<string, string>>({})
  const [allWorked, setAllWorked] = useState(false)
  const agentsNow = useStore((s) => s.agents)
  const worked = useMemo(() => workedFolders(agentsNow), [agentsNow])
  const [step, setStep] = useState<TourStep>('project')
  const [birth, setBirth] = useState<Birth>(emptyBirth)
  const [choice, setChoice] = useState<TourChoice>(() => ({ engine: defaultHarnessId(), provider: '', silos: {} }))
  const [compat, setCompat] = useState<EngineCompat[]>([])
  const [providers, setProviders] = useState<ProviderView[] | null>(null)
  const [silos, setSilos] = useState<SiloRow[] | null>(null)
  // per engine, the classes a new project starts with (GET /api/settings):
  // none for an engine that declares nothing — no «At start» step
  const [startClasses, setStartClasses] = useState<Record<string, ChosenClass[]>>({})
  const [facts, setFacts] = useState<StartingFacts | null>(null)
  const [busy, setBusy] = useState(false)
  // silo changes already made by an earlier Create that failed after them
  const applied = useRef(new Set<string>())
  const opener = useTaskOpen({ taskKey: '', name: FIRST_AGENT_NAME, onDone: () => refreshTasks() })
  const [error, setError] = useState<string | null>(null)

  const loadProviders = useCallback(async (): Promise<ProviderView[]> => {
    const list = (await soft(() => api.providers.list())) ?? []
    setProviders(list)
    return list
  }, [])

  useEffect(() => {
    void soft(() => api.harness()).then((s) => setCompat(s?.compat ?? []))
    void loadProviders()
    void soft(() => api.silos.list()).then((l) => setSilos(l ? siloRows(l.silos ?? [], l.available ?? []) : []))
    void soft(() => api.platformSettings.get()).then((v) => setStartClasses(v?.startingSet ?? {}))
  }, [loadProviders])

  const engines = useMemo(() => engineRows(descriptors, compat), [descriptors, compat])
  // no Engine step (one engine runs here): the tour runs that one
  useEffect(() => {
    const only = engineOf(choice.engine, engines)
    if (only !== choice.engine) setChoice((c) => withEngine(c, only))
  }, [engines, choice.engine])
  const classes = useMemo(() => startClasses[choice.engine] ?? [], [startClasses, choice.engine])
  const steps = useMemo(() => tourSteps(classes, engines), [classes, engines])
  // what you set up here and what the account sends, read for the folder
  // the agent would get: an existing project's, or none yet (a new one)
  const folderAsked = birth.project.kind === 'new' ? '' : birth.project.folder
  useEffect(() => {
    if (classes.length === 0) {
      setFacts(null)
      return
    }
    let live = true
    const t = setTimeout(() => {
      void soft(() => api.startingSet({ framework: choice.engine, folder: folderAsked, facts: true })).then((p) => {
        if (live) setFacts(p?.facts ?? null)
      })
    }, 300)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [classes.length, choice.engine, folderAsked])

  const engine = descriptorOf(choice.engine)

  const clean = birth.name.trim()
  const known = useMemo(() => knownProjects(agents), [agents])
  const problems = birthProblems(birth, known, projectsFolder.path)
  const engineRefused = engines.find((r) => r.id === choice.engine && !r.usable) ?? null
  const ready = engineRefused === null && birthReady(problems)

  // a provider connected or signed in here is picked: the new id
  async function providersChanged(): Promise<void> {
    const before = new Set((providers ?? []).map((p) => p.id))
    const after = await loadProviders()
    const fresh = after.find((p) => !before.has(p.id))
    if (fresh) setChoice((c) => ({ ...c, provider: fresh.id === 'default' ? '' : fresh.id }))
  }

  // the silo changes, each on its own: what failed is said, nothing stops
  async function applySilos(): Promise<string[]> {
    const ops = siloOps(silos ?? [], choice.silos)
    const fresh = (sid: string): boolean => !applied.current.has(sid)
    const failed: string[] = []
    for (const sid of ops.uninstall.filter(fresh)) {
      try {
        await api.silos.uninstall(sid)
        applied.current.add(sid)
      } catch {
        failed.push(sid)
      }
    }
    for (const sid of ops.install.filter(fresh)) {
      try {
        const { submission } = await api.silos.installAvailable(sid)
        applied.current.add(sid) // submitted: a retry must not submit it twice
        await api.silos.approve(submission.id, { digest: submission.digest, producers: [], automation: false })
      } catch {
        failed.push(sid)
      }
    }
    return failed
  }

  // what every first agent needs before it is born: the silos picked, what
  // new projects start with, the engine wired. Says what could not be done.
  async function prepare(): Promise<string | null> {
    const failed = await applySilos()
    // what a new project starts with: saved only when it differs from
    // Recommended (or a stored choice goes back to it) — before the
    // agent, whose folder is born with it
    let startWarn: string | null = null
    const startPatch = startingSetPatch(choice.engine, classes, choice.start ?? {})
    if (startPatch) {
      try {
        const v = await api.platformSettings.setStartingSet(startPatch)
        setStartClasses(v?.startingSet ?? {})
        setChoice((c) => ({ ...c, start: {} }))
      } catch {
        startWarn = 'Couldn’t save what new projects start with — its project starts with the recommended set; change it in Settings › Engines.'
      }
    }
    // an engine Silos uses is a WIRED engine (owner 23-11): connecting it
    // on the first run installs the two hooks — what they are is said in
    // Settings › Engines, which removes them (the tour says only that
    // Silos connects to it). Never re-added behind the owner's
    // back: if they go missing later, a Needs-you row says so instead.
    let hooksWarn: string | null = null
    try {
      if (choice.engine === defaultHarnessId()) await api.installClaudeHooks()
    } catch {
      hooksWarn = 'Couldn’t wire Claude Code (its hooks) — finish it in Settings › Engines.'
    }
    const silosWarn =
      [failed.length ? `Couldn’t change ${failed.join(', ')} — finish it in Settings › Silos.` : null, hooksWarn, startWarn].filter(Boolean).join(' ') || null
    return silosWarn
  }

  // the folders this machine already worked in, each made a project with
  // an agent of its own named like it: their conversations are then its
  // (they are read where they are — nothing is copied or moved)
  async function bringIn(): Promise<void> {
    const todo = worked.filter((w) => picks[w.folder] ?? true)
    if (busy || todo.length === 0 || machineOut || engineRefused !== null) return
    setBusy(true)
    setError(null)
    const refused: Record<string, string> = {}
    let made = 0
    try {
      const warn = await prepare()
      for (const w of todo) {
        try {
          const r = await api.agents.create({ name: basename(w.folder), folder: w.folder, ...agentPayloadExtras(choice, defaultHarnessId()) })
          made += 1
          const said = [r.warn, made === 1 ? warn : null].filter(Boolean).join(' ')
          if (made === 1 && (said || r.startWarn))
            startFirstMeeting({ agentId: r.agent.id, ...(said ? { warn: said } : {}), ...(r.startWarn ? { startWarn: r.startWarn } : {}) })
        } catch (err) {
          refused[w.folder] = err instanceof Error ? err.message : String(err)
        }
      }
      setRefused(refused)
      // one made is enough to leave: Home shows them; what was refused is
      // still reachable through New agent, which says the same words
      if (made > 0) {
        await loadOverview()
        // what came in is the Console's: its start page
        useStore.getState().changePage({ kind: 'console' })
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  // `first`: the one-question run — the agent is born with every default
  // and that sentence opens its first conversation
  async function create(first?: string): Promise<void> {
    if (busy || (first === undefined ? !ready : !askReady)) return
    const born = first === undefined ? birth : askBirth
    setBusy(true)
    setError(null)
    try {
      const silosWarn = await prepare()
      const made = await api.agents.create({ ...birthPayload(born), ...agentPayloadExtras(choice, defaultHarnessId()) })
      const warn = [made.warn, silosWarn].filter(Boolean).join(' ')
      // the tour lands on its first minute; the one question lands in the
      // conversation it asked for — what could not be set up is kept for
      // its page either way
      if (first === undefined || warn || made.startWarn)
        startFirstMeeting({ agentId: made.agent.id, ...(warn ? { warn } : {}), ...(made.startWarn ? { startWarn: made.startWarn } : {}) })
      await loadOverview()
      if (first === undefined) useStore.getState().changePage({ kind: 'agent', id: made.agent.id })
      else {
        // the sentence is its first task, and it goes in on it — the way
        // work is given everywhere else (FirstMeeting's «Make it a task
        // instead»): the engine's own surface, briefed at launch
        // Welcome has given the pane away by now (the agent exists): a task
        // that could not be made or opened lands on its page, where the
        // same box waits («What should it do first?»)
        try {
          const [head = '', ...rest] = first.split('\n')
          const details = rest.join('\n').trim()
          const r = await api.tasksNew({
            folder: made.agent.folder!,
            plan: STANDING_PLAN,
            title: head.slice(0, 300),
            owner: made.agent.id,
            ...(details || head.length > 300 ? { details: head.length > 300 ? first : details } : {}),
          })
          refreshTasks()
          // how it is opened is the agent's as the overview now says it (its engine's surface)
          const now = useStore.getState().agents.find((x) => x.id === made.agent.id) ?? made.agent
          if (!(await opener.go(surfaceOfAgent(now), r.key))) throw new Error('not opened')
        } catch {
          if (!warn && !made.startWarn) startFirstMeeting({ agentId: made.agent.id })
          useStore.getState().changePage({ kind: 'agent', id: made.agent.id })
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  // what each step has picked, under its name on the rail
  const siloCount = (silos ?? []).filter((r) => choice.silos[r.id] ?? r.on).length
  const picked: Record<TourStep, string> = {
    project: projectName(birth) || PROJECT_NEW,
    who: clean || 'An agent',
    engine: engine.label,
    'runs-on': choice.provider === '' ? (engine.ui.ownLogin ? 'Its own sign-in' : 'Your subscription') : providerLabel(providers ?? [], choice.provider),
    'at-start': classes.every((c) => classOn(c, choice.start ?? {}) === c.recommended) ? 'Recommended' : 'Your choice',
    silos: silos === null ? '…' : `${siloCount} on`,
  }
  // a step whose pick can't run yet says so on the rail (the machine's
  // Claude login, signed out) — signing in is that step's, never the first's
  const machineOut =
    choice.provider === '' &&
    !engine.ui.ownLogin &&
    engine.providerKinds.includes('claude-account') &&
    (providers ?? []).some((p) => p.kind === 'claude-account' && p.id === 'default' && !p.account.loggedIn)
  if (machineOut) picked['runs-on'] = 'Not signed in yet'
  // the one question: the same birth with every default, under a fixed name
  const askBirth: Birth = { ...emptyBirth(), name: FIRST_AGENT_NAME }
  const askProblems = birthProblems(askBirth, known, projectsFolder.path)
  const askText = ask.trim()
  const askReady = engineRefused === null && birthReady(askProblems) && !machineOut && askText !== ''
  const attention: Partial<Record<TourStep, boolean>> = {
    project: problems.project !== null || errorAtProject(error),
    who: problems.name !== null,
    'runs-on': machineOut,
    engine: engineRefusedId(engines, choice.engine),
  }
  // a step the tour no longer has (At start after switching engines, Engine
  // once a second one proves unusable) gives way to the nearest one before it
  const order = TOUR_STEPS.map((s) => s.id)
  const shown: TourStep =
    order
      .slice(0, order.indexOf(step) + 1)
      .reverse()
      .find((id) => steps.some((s) => s.id === id)) ?? 'project'
  // a refusal that names a field is said under it while its step is shown
  const errorAt = error ? fieldForError(error) : null
  const errorField = (errorAt === 'project' && shown === 'project') || (errorAt === 'name' && shown === 'who') ? errorAt : null
  const at = steps.findIndex((s) => s.id === shown)
  const next = steps[at + 1]
  const back = steps[at - 1]
  const showApps = (mode === 'ask' || off) && appOffers.length > 0
  // apps come first: with nothing else to carry on, the agent is one line
  const folded = showApps && !off && !giving && worked.length === 0

  return (
    <div className="flex flex-1 items-start justify-center overflow-y-auto px-4 py-8 sm:px-6 sm:pt-[12vh]">
      {/* not a <form>: steps carry their own (Claude's sign-in, the connect
          cards), and a form inside a form makes the browser submit the page
          itself — Create and Enter are explicit instead */}
      <div data-testid="welcome" className={showApps && !off && !folded ? 'w-full max-w-lg lg:max-w-[62rem]' : 'w-full max-w-lg'}>
        <Logo size={28} />
        <div className={showApps && !off && !folded ? 'lg:grid lg:grid-cols-[minmax(0,1fr)_27rem] lg:gap-x-12' : ''}>
          {/* the app comes first: what this machine is for, one gesture each */}
          {showApps ? (
            <section data-testid="welcome-apps" aria-labelledby="welcome-apps-h" className="mt-6">
              <h1 id="welcome-apps-h" className="font-display text-[30px] leading-tight tracking-tight text-ink sm:text-[36px]">
                Start with an app
              </h1>
              <p className="mt-2 max-w-[48ch] text-pretty text-[14px] leading-relaxed text-ink-2">
                Silos installs it on this machine, runs it on your accounts and keeps it up to date.
              </p>
              <ul className="mt-5 divide-y divide-line rounded-2xl border border-line bg-veil-light dark:bg-panel">
                {appOffers.map((o) => (
                  <li key={o.id} className="flex items-center justify-between gap-4 px-4 py-4 sm:px-5">
                    <div className="min-w-0">
                      <h2 className="font-display text-[22px] leading-tight text-ink">{offerName(o)}</h2>
                      <p className="mt-1 text-pretty text-[13.5px] leading-snug text-ink-2">{whatItIs(offerName(o), o.description)}</p>
                    </div>
                    <AddButton o={o} primary />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {off ? (
            <button type="button" onClick={() => useStore.getState().skipWelcome()} className="mt-5 text-sm text-ink-3 hover:text-ink">
              Skip for now
            </button>
          ) : folded ? (
            <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line pt-5">
              <button
                type="button"
                data-testid="welcome-give"
                onClick={() => setGiving(true)}
                className="rounded-sm text-sm font-medium text-ink hover:text-terracotta-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-terracotta"
              >
                Or give an agent some work →
              </button>
              <span className="flex-1" />
              <button type="button" onClick={() => useStore.getState().skipWelcome()} className="text-sm text-ink-3 hover:text-ink">
                Skip for now
              </button>
            </div>
          ) : (
            <div className={showApps ? 'mt-10 min-w-0 border-t border-line pt-7 lg:mt-6 lg:border-l lg:border-t-0 lg:pl-12 lg:pt-0' : 'min-w-0'}>
              {mode === 'ask' ? (
                <section data-testid="welcome-ask" className={showApps ? '' : 'mt-6'}>
                  {showApps ? (
                    <>
                      <h2 className="font-display text-[20px] leading-tight text-ink">Or give an agent some work</h2>
                      <label htmlFor="welcome-ask-text" className="mt-3 block text-[13.5px] text-ink-2">
                        What do you want done?
                      </label>
                    </>
                  ) : (
                    <h1 className="font-display text-[26px] leading-tight tracking-tight text-ink">
                      <label htmlFor="welcome-ask-text">What do you want done?</label>
                    </h1>
                  )}
                  <textarea
                    id="welcome-ask-text"
                    autoFocus={!showApps || giving}
                    rows={3}
                    value={ask}
                    onChange={(e) => {
                      setAsk(e.target.value)
                      setError(null)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault()
                        void create(askText)
                      }
                    }}
                    placeholder="Say it in a sentence — you can change everything later."
                    className="mt-4 w-full resize-none rounded-xl border border-line bg-panel/60 px-4 py-3 text-[15px] leading-relaxed text-ink placeholder:text-ink-3 focus:border-ink-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-terracotta/40"
                  />
                  {/* the one thing that cannot be defaulted: this machine never signed in */}
                  {machineOut ? (
                    <div data-testid="welcome-ask-signin" className="mt-4">
                      <RunsOnStep
                        engine={engine}
                        providers={providers}
                        provider={choice.provider}
                        onPick={(p) => setChoice((c) => ({ ...c, provider: p }))}
                        onChanged={() => void providersChanged()}
                      />
                    </div>
                  ) : null}
                  {engineRefused ? (
                    <p role="alert" className="mt-4 text-sm text-terracotta-strong">
                      {engineRefused.why ? `${engineRefused.why.replace(/[\s.]+$/, '')}.` : `${engineRefused.label} can’t run on this machine.`} Install it and
                      come back.
                    </p>
                  ) : null}
                  {error ? (
                    <p role="alert" className="mt-4 text-sm text-terracotta-strong">
                      {error}
                    </p>
                  ) : null}
                  <OpeningLine opener={opener} />
                  <div className="mt-4 flex items-center gap-4">
                    <button type="button" onClick={() => useStore.getState().skipWelcome()} className="text-sm text-ink-3 hover:text-ink">
                      Skip for now
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('tour')
                        setError(null)
                      }}
                      className="text-sm text-ink-2 hover:text-ink"
                    >
                      Set it up yourself
                    </button>
                    <span className="flex-1" />
                    <button
                      type="button"
                      onClick={() => void create(askText)}
                      disabled={busy || !askReady}
                      className="rounded-lg bg-terracotta-strong px-5 py-2.5 text-sm font-medium text-on-terracotta hover:opacity-90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta/40"
                    >
                      {busy ? 'Starting…' : 'Start'}
                    </button>
                  </div>
                  <p className="mt-5 text-[12.5px] leading-relaxed text-ink-3">
                    Silos gives the work to an agent it makes for you, {FIRST_AGENT_NAME}, in a project folder of its own
                    {projectsFolder.path ? (
                      <>
                        {' '}
                        under <span className="text-ink-2">{projectsFolder.path}</span>
                      </>
                    ) : null}
                    . {keepsOut(FIRST_AGENT_NAME)}
                  </p>
                  {worked.length > 0 ? (
                    <section data-testid="welcome-worked" aria-labelledby="welcome-worked-h" className="mt-8 border-t border-line pt-6">
                      <h2 id="welcome-worked-h" className="text-[15px] font-medium text-ink">
                        Or carry on where you were
                      </h2>
                      <p className="mt-1 text-[12.5px] leading-relaxed text-ink-3">
                        You already worked in these folders. Each becomes a project with an agent of its own, and its conversations stay where they are.
                      </p>
                      <ul className="mt-3 divide-y divide-line/70">
                        {(allWorked ? worked : worked.slice(0, WORKED_SHOWN)).map((w) => (
                          <li key={w.folder} className="py-2">
                            <label className="flex cursor-pointer items-baseline gap-3">
                              <input
                                type="checkbox"
                                checked={picks[w.folder] ?? true}
                                onChange={(e) => setPicks((p) => ({ ...p, [w.folder]: e.target.checked }))}
                                className="translate-y-0.5 accent-terracotta"
                              />
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm text-ink">{basename(w.folder)}</span>
                                <span className="block truncate text-[12px] text-ink-3" title={w.folder}>
                                  {w.folder}
                                </span>
                              </span>
                              <span className="shrink-0 text-[12px] tabular-nums text-ink-3">
                                {w.conversations} {w.conversations === 1 ? 'conversation' : 'conversations'}
                              </span>
                            </label>
                            {refused[w.folder] ? (
                              <p role="alert" className="ml-7 mt-1 text-[12.5px] text-terracotta-strong">
                                {refused[w.folder]}
                              </p>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                      <div className="mt-3 flex items-center gap-4">
                        {!allWorked && worked.length > WORKED_SHOWN ? (
                          <button type="button" onClick={() => setAllWorked(true)} className="text-sm text-ink-2 hover:text-ink">
                            Show all {worked.length}
                          </button>
                        ) : null}
                        <span className="flex-1" />
                        <button
                          type="button"
                          onClick={() => void bringIn()}
                          disabled={busy || machineOut || engineRefused !== null || !worked.some((w) => picks[w.folder] ?? true)}
                          className="rounded-lg border border-line px-4 py-2 text-sm font-medium text-ink hover:border-ink-3 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta/40"
                        >
                          {busy ? 'Bringing them in…' : 'Bring them in'}
                        </button>
                      </div>
                    </section>
                  ) : null}
                </section>
              ) : (
                <>
                  <ol aria-label="Setup" className="mt-5 grid gap-2" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
                    {steps.map((s, i) => {
                      const current = s.id === shown
                      const seen = i < at
                      return (
                        <li key={s.id}>
                          <button
                            type="button"
                            onClick={() => setStep(s.id)}
                            aria-current={current ? 'step' : undefined}
                            className={`group flex w-full flex-col items-start border-t-2 pt-2 text-left focus-visible:outline-none ${current ? 'border-terracotta' : seen ? 'border-ink-2' : 'border-line hover:border-ink-3'}`}
                          >
                            <span className={`flex items-center gap-1 text-[12px] ${current ? 'text-ink' : 'text-ink-2 group-hover:text-ink'}`}>
                              {seen ? (
                                <Check size={11} aria-hidden="true" className="text-ink-2" />
                              ) : (
                                <span aria-hidden="true" className="tabular-nums text-ink-3">
                                  {i + 1}
                                </span>
                              )}
                              {s.name}
                            </span>
                            <span
                              className={`mt-0.5 w-full truncate text-[11.5px] ${attention[s.id] ? 'text-terracotta-strong' : 'text-ink-3 group-focus-visible:text-ink'}`}
                            >
                              {picked[s.id]}
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ol>

                  <div className="mt-6">
                    {shown === 'project' ? (
                      <ProjectStep
                        birth={birth}
                        known={known}
                        agents={agents}
                        problems={problems}
                        onEnter={() => {
                          if (ready) void create()
                          else if (next) setStep(next.id)
                        }}
                        errors={{ project: errorField === 'project' ? error : null }}
                        onBirth={(d) => {
                          setBirth((cur) => ({ ...cur, ...d }))
                          setError(null)
                        }}
                      />
                    ) : shown === 'who' ? (
                      <WhoStep
                        birth={birth}
                        problems={problems}
                        onEnter={() => void create()}
                        errors={{ name: errorField === 'name' ? error : null }}
                        onBirth={(d) => {
                          setBirth((cur) => ({ ...cur, ...d }))
                          setError(null)
                        }}
                      />
                    ) : shown === 'engine' ? (
                      <EngineStep rows={engines} engine={choice.engine} onPick={(eid) => setChoice((c) => withEngine(c, eid))} />
                    ) : shown === 'runs-on' ? (
                      <RunsOnStep
                        engine={engine}
                        providers={providers}
                        provider={choice.provider}
                        onPick={(p) => setChoice((c) => ({ ...c, provider: p }))}
                        onChanged={() => void providersChanged()}
                      />
                    ) : shown === 'at-start' ? (
                      <AtStartStep
                        name={clean}
                        classes={classes}
                        facts={facts}
                        ticks={choice.start ?? {}}
                        onToggle={(cid, on) => setChoice((c) => ({ ...c, start: { ...(c.start ?? {}), [cid]: on } }))}
                      />
                    ) : (
                      <SilosStep rows={silos} choice={choice.silos} onToggle={(sid, on) => setChoice((c) => ({ ...c, silos: { ...c.silos, [sid]: on } }))} />
                    )}
                  </div>

                  {engineRefused ? (
                    <p role="alert" className="mt-4 text-sm text-terracotta-strong">
                      {engineRefused.why
                        ? `${engineRefused.why.replace(/[\s.]+$/, '')}.`
                        : `${engineRefused.label} can’t run on this machine. Install it and come back.`}
                      {steps.some((s) => s.id === 'engine') ? ' Or pick another engine.' : ''}
                    </p>
                  ) : null}
                  {error && errorField !== 'project' && errorField !== 'name' ? (
                    <p role="alert" className="mt-4 text-sm text-terracotta-strong">
                      {error}
                    </p>
                  ) : null}

                  <div className="mt-6 flex items-center gap-3">
                    {back ? (
                      <button type="button" onClick={() => setStep(back.id)} className="text-sm text-ink-2 hover:text-ink">
                        Back
                      </button>
                    ) : (
                      // nothing is made: Home takes the pane, the sidebar's «+» guides
                      <button type="button" onClick={() => useStore.getState().skipWelcome()} className="text-sm text-ink-3 hover:text-ink">
                        Skip for now
                      </button>
                    )}
                    <span className="flex-1" />
                    {next ? (
                      <button
                        type="button"
                        onClick={() => setStep(next.id)}
                        className="rounded-lg border border-line px-4 py-2.5 text-sm font-medium text-ink hover:border-ink-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta/40"
                      >
                        {next.name}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void create()}
                      disabled={busy || !ready}
                      className="rounded-lg bg-terracotta-strong px-5 py-2.5 text-sm font-medium text-on-terracotta hover:opacity-90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta/40"
                    >
                      {busy ? 'Creating…' : 'Create'}
                    </button>
                  </div>
                  <p className="mt-2 text-right text-[11.5px] text-ink-3">{keepsOut(clean)}</p>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

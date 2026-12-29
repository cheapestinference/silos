// settings/Engines.tsx — Settings › Engines (each thing has one
// house). The machine the agents run on, one section per engine: its
// version and the one button that updates it, Silos' compatibility verdict,
// and what Silos writes into that engine's own settings (Claude Code's
// transcript retention and Silos' hooks). Every «update your engine» door
// of the product lands here — Home's engine rows, a task that couldn't
// start, an agent's skipped start, its first meeting.
//
// Not here, on purpose: the engine's accounts and providers (Accounts &
// providers), its console colours (Appearance), its phone push (Notifications).
import { ConsoleDefaults } from '../ProvidersTab'
import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { descriptorIn, setHarnessDescriptors, useHarnessDescriptors } from '../../lib/harnesses'
import { relTimeOf } from '../../lib/rel-time'
import type {
  AddableEngine,
  EngineCompat,
  EngineSwitch,
  EnginePageLine,
  HarnessDescriptor,
  HarnessStatus,
  HarnessUpdate,
  OtherHarnessStatus,
} from '../../lib/types'
import { Page, QUIET_BTN, Section, SettingRow, UpgradeSelect, type UpgradeMode } from './primitives'

export function EnginesTab() {
  // one /api/harness per visit: Claude Code's row reads it, and the other
  // engines' sections are drawn from its `others`
  // read here, not in a part: a part that is not on screen is not mounted,
  // and the other engines' parts are drawn from this reading
  const [status, setStatus] = useState<HarnessStatus | null | undefined>(undefined)
  useEffect(() => {
    let cancelled = false
    Promise.resolve(api.harness()).then(
      (v) => {
        if (!cancelled) setStatus(v ?? null)
      },
      () => {
        if (!cancelled) setStatus(null)
      },
    )
    return () => {
      cancelled = true
    }
  }, [])
  const harness = status ?? null
  const descriptors = useHarnessDescriptors()
  return (
    <Page>
      <ClaudeCodeSection harness={status} upgrades={harness?.switches?.find((w) => w.harness === harness.harness) ?? null} />
      {(harness?.others ?? []).map((o) => (
        <EngineSection
          key={o.harness}
          status={o}
          descriptor={descriptorIn(descriptors, o.harness)}
          compat={harness?.compat?.find((c) => c.harness === o.harness) ?? null}
          upgrades={harness?.switches?.find((w) => w.harness === o.harness) ?? null}
        />
      ))}
      <MoreEngines />
      <ConsoleDefaults />
    </Page>
  )
}

// The engines Silos does not ship: the public list of agents that speak the
// Agent Client Protocol, each added under its own name with one click. What
// an add will run is on the row before the click — Silos starts that command
// at every turn of an agent on that engine.
const ADDABLE_AT_REST = 6
function MoreEngines() {
  const [list, setList] = useState<{ engines: AddableEngine[]; stale: boolean; error?: string } | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<{ id: string; text: string } | null>(null)
  const [filter, setFilter] = useState('')
  const [all, setAll] = useState(false)
  const load = (): void => {
    // an answer that is not a list (a server older than this page) leaves the section quiet, never broken
    Promise.resolve(api.addableEngines()).then(
      (r) => {
        if (Array.isArray(r?.engines)) setList(r)
      },
      (err: unknown) => setFailed(err instanceof Error ? err.message : String(err)),
    )
  }
  useEffect(load, [])

  async function act(e: AddableEngine): Promise<void> {
    setBusy(e.id)
    setError(null)
    try {
      if (e.added) await api.removeEngine(e.id)
      else await api.addEngine(e.id)
      // the rest of the product learns the engine exists (the agent form, the pickers)
      setHarnessDescriptors((await api.harnesses()).harnesses)
      load()
    } catch (err) {
      setError({ id: e.id, text: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusy(null)
    }
  }

  const q = filter.trim().toLowerCase()
  const engines = list?.engines ?? []
  const added = engines.filter((e) => e.added)
  const rest = engines.filter((e) => !e.added && (q === '' || `${e.label} ${e.id} ${e.description}`.toLowerCase().includes(q)))
  // what can be added first; what cannot, after
  const ordered = [...rest.filter((e) => e.command !== null), ...rest.filter((e) => e.command === null)]
  const shown = all || q !== '' ? ordered : ordered.slice(0, ADDABLE_AT_REST)
  const row = (e: AddableEngine) => (
    <SettingRow
      key={e.id}
      label={
        <span data-testid={`addable-engine-${e.id}`}>
          {e.label}
          {e.version ? <span className="ml-1.5 font-mono text-[11px] text-ink-3">{e.version}</span> : null}
        </span>
      }
      hint={
        <>
          {e.description ? <span className="block">{e.description}</span> : null}
          {e.command ? (
            <span className="block">
              {e.added ? 'Runs' : 'Adding it runs'}{' '}
              <span className="font-mono">{[...Object.entries(e.env ?? {}).map(([k, v]) => `${k}=${v}`), ...e.command].join(' ')}</span> at every turn, on its
              own login.
            </span>
          ) : (
            <span className="block">Not offered here — {e.unavailable}.</span>
          )}
          {error?.id === e.id ? <span className="block text-terracotta-strong">{error.text}</span> : null}
        </>
      }
    >
      {e.command || e.added ? (
        <button type="button" onClick={() => void act(e)} disabled={busy !== null} className={QUIET_BTN}>
          {busy === e.id ? (e.added ? 'Removing…' : 'Adding…') : e.added ? 'Remove' : 'Add'}
        </button>
      ) : null}
    </SettingRow>
  )
  return (
    <Section
      title="More engines"
      description="Other coding agents Silos can run in chat, from their public list. An added engine appears wherever an agent’s engine is chosen. Silos checks what such an agent asks it — not what it does on its own — so its fence is partial."
    >
      {failed ? <p className="text-xs text-terracotta-strong">The list could not be read — {failed}</p> : null}
      {list === null && !failed ? <p className="text-xs text-ink-3">Reading the list…</p> : null}
      {added.map(row)}
      {list !== null ? (
        <div className="border-t border-line py-3 first:border-t-0">
          <input
            value={filter}
            onChange={(ev) => setFilter(ev.target.value)}
            placeholder={`Search ${engines.length - added.length} engines`}
            aria-label="Search engines to add"
            className="w-full max-w-xs rounded-md border border-line bg-panel px-2.5 py-1.5 text-sm text-ink placeholder:text-ink-3 focus:border-ink-2 focus:outline-none"
          />
          {list.stale ? <p className="mt-1.5 text-xs text-ink-3">An earlier copy of the list: it could not be refreshed ({list.error}).</p> : null}
          {list.error && !list.stale ? <p className="mt-1.5 text-xs text-terracotta-strong">The list could not be read — {list.error}</p> : null}
        </div>
      ) : null}
      {shown.map(row)}
      {shown.length < ordered.length ? (
        <button type="button" onClick={() => setAll(true)} className="mt-2 text-xs text-ink-2 underline-offset-2 hover:underline">
          Show all {ordered.length}
        </button>
      ) : null}
      {list !== null && q !== '' && ordered.length === 0 ? <p className="py-2 text-xs text-ink-3">No engine matches.</p> : null}
    </Section>
  )
}

// x.y.z numeric comparison (prerelease ignored): true when a is newer.
function newer(a: string, b: string): boolean {
  const pa = a.split('-')[0]!.split('.').map(Number)
  const pb = b.split('-')[0]!.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d > 0
  }
  return false
}

const mono = (x: string) => <span className="font-mono text-ink">{x}</span>

// An engine's upgrade switch: written in the engine's OWN setting (the
// server's EngineSwitch names it), so what the engine does is what this
// says. Absent: the engine has no update setting Silos may set.
function UpgradeRow({ initial }: { initial: EngineSwitch }) {
  const [sw, setSw] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  async function change(mode: UpgradeMode): Promise<void> {
    setSaving(true)
    setError(null)
    try {
      setSw(await api.setHarnessSwitch(sw.harness, mode))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }
  return (
    <SettingRow
      label="Updates"
      hint={
        <>
          <span className="block">
            {sw.mode === 'auto' ? (
              `${sw.name} updates itself.`
            ) : sw.mode === 'manual' ? (
              `${sw.name} does not update itself; Home says when a newer one is out.`
            ) : sw.mode === 'pinned' ? (
              `${sw.name} stays on this version; nothing is said.`
            ) : (
              <span className="text-terracotta-strong">Could not read its setting.</span>
            )}{' '}
            Set by <span className="font-mono">{sw.where}</span>.
          </span>
          {error ? <span className="block text-terracotta-strong">{error}</span> : null}
        </>
      }
    >
      <UpgradeSelect
        label={`${sw.name} updates`}
        testId={`engine-upgrades-${sw.harness}`}
        value={sw.mode ?? 'manual'}
        disabled={saving}
        onChange={(m) => void change(m)}
        words={{ manual: 'you update it', auto: 'it updates itself', pinned: 'stays on this version' }}
      />
    </SettingRow>
  )
}

// The harness's version, and the one button that updates it.
// ONE Claude Code: the `claude` on PATH runs consoles and chats alike, so
// `claude update` moves both; the Agent SDK library ships with Silos and is
// shown with the release it is paired with, never offered a button. The
// engine's compatibility verdict (server harness.ts) is said under the
// versions in its own words: terracotta when Silos refuses something on it.
function HarnessRow({ status }: { status: HarnessStatus | null | undefined }) {
  // the tab's one reading (EnginesTab), then this row's own after an update
  const [own, setInfo] = useState<HarnessStatus | null | undefined>(undefined)
  const info = own !== undefined ? own : status
  const [state, setState] = useState<'idle' | 'updating' | 'error'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<HarnessUpdate | null>(null)

  async function update(): Promise<void> {
    if (!info) return
    setState('updating')
    setError(null)
    try {
      const r = await api.updateHarness()
      setDone(r)
      setInfo({ ...info, console: { ...info.console, version: r.after ?? info.console.version } })
      setState('idle')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setState('error')
    }
  }

  if (info === undefined) return <SettingRow label="Version" hint="Checking…" />
  if (info === null) return <SettingRow label="Version" hint={<span className="text-terracotta-strong">Could not read Claude Code&rsquo;s version.</span>} />

  const installed = info.console.version
  // the verdict as of the update, when one ran: a fresh status says it again
  const compat = done ? null : (info.compat?.find((c) => c.harness === info.harness) ?? null)
  // an engine older than Silos needs is updated here even when npm could
  // not be asked for its latest (the verdict already says it is behind)
  const canUpdate = installed !== null && ((info.latest !== null && newer(info.latest, installed)) || compat?.state === 'outdated')
  // «up to date» only when it is: a verdict that is not ok (a newer line than
  // Silos' library — Silos is the one to update) says itself instead
  const upToDate = info.latest !== null && installed !== null && (compat === null || compat.state === 'ok')

  return (
    <SettingRow
      label="Version"
      hint={
        <>
          <span className="block">
            Consoles and chats run {installed ? mono(installed) : 'an unknown version'}
            {info.library?.version ? (
              <>
                {' '}
                · {info.library.name} {mono(info.library.version)}
                {info.library.pairedWith ? <> (paired with {mono(info.library.pairedWith)})</> : null}
              </>
            ) : null}
            {info.latest ? <> · latest {mono(info.latest)}</> : null}.
          </span>
          {done ? (
            done.after && done.after !== done.before ? (
              <span className="block">
                Updated to {mono(done.after)}. New consoles use {done.after}; open ones keep theirs until they restart.
              </span>
            ) : (
              <span className="block">
                {done.after ? (
                  <>Already the newest — claude update found nothing newer than {mono(done.after)}.</>
                ) : (
                  'claude update finished; the version could not be read.'
                )}
              </span>
            )
          ) : null}
          <CompatLine compat={compat} />
          {info.latest === null ? <span className="block">Could not check npm for a newer version.</span> : null}
          {state === 'error' ? <span className="block text-terracotta-strong">Update failed — {error}</span> : null}
        </>
      }
    >
      {canUpdate || state === 'updating' ? (
        <button type="button" onClick={() => void update()} disabled={state === 'updating'} className={QUIET_BTN}>
          {state === 'updating' ? 'Updating…' : info.latest !== null && newer(info.latest, installed ?? '') ? `Update to ${info.latest}` : 'Update'}
        </button>
      ) : upToDate ? (
        <span className="text-xs text-ink-2">✓ up to date</span>
      ) : null}
    </SettingRow>
  )
}

// An engine's compatibility verdict, in the server's one line (harness-run.ts
// EngineCompat): terracotta when Silos refuses its consoles or chats, quiet
// when it only has to catch up (a newer engine than its library). Nothing
// when ok.
// `ahead` is Silos' own update, never the engine's (no button of this page
// does it): said so, with the command that updates THIS Silos — else the
// owner clicks another engine's Update and nothing happens.
function CompatLine({ compat }: { compat: EngineCompat | null | undefined }) {
  if (!compat || compat.state === 'ok' || !compat.message) return null
  if (compat.state === 'ahead') {
    return (
      <span className="block text-ink-2" title={compat.message}>
        {compat.name} {compat.installed ? mono(compat.installed) : null} is newer than this Silos was built for — chats keep running. This is Silos&rsquo;
        update, not {compat.name}&rsquo;s{compat.update ? <>: {mono(compat.update)}</> : '.'}
      </span>
    )
  }
  return <span className={`block ${compat.refuses.length > 0 ? 'text-terracotta-strong' : 'text-ink-2'}`}>{compat.message}</span>
}

// Claude Code: its version, then what Silos keeps in ~/.claude/settings.json
// for it — how long transcripts live, and Silos' two hooks. Claude Code
// deletes transcripts older than cleanupPeriodDays (default 30); for a
// product that promises history and routines that never die, Silos
// surfaces it and offers to pin it.
function ClaudeCodeSection({ harness, upgrades }: { harness: HarnessStatus | null | undefined; upgrades?: EngineSwitch | null }) {
  const [info, setInfo] = useState<Awaited<ReturnType<typeof api.claudeSettings>> | null | undefined>(undefined)
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [hooksStatus, setHooksStatus] = useState<'idle' | 'saving' | 'removing' | 'error'>('idle')
  const [backup, setBackup] = useState<string | null>(null)
  // the editable number: a draft string so typing is free;
  // Save is the only writer. Synced from the server view when it lands.
  const [days, setDays] = useState('')

  useEffect(() => {
    let cancelled = false
    Promise.resolve(api.claudeSettings())
      .then((v) => {
        if (!cancelled) {
          setInfo(v)
          setDays(String(v.cleanupPeriodDays))
        }
      })
      .catch(() => {
        if (!cancelled) setInfo(null)
      })
    return () => {
      cancelled = true
    }
  }, [])

  async function installHooks(): Promise<void> {
    if (!info) return
    setHooksStatus('saving')
    try {
      const r = await api.installClaudeHooks()
      setInfo({ ...info, hooks: r.view.hooks })
      setHooksStatus('idle')
    } catch {
      setHooksStatus('error')
    }
  }

  // the way out: Silos' two entries leave settings.json, nothing else does
  async function uninstallHooks(): Promise<void> {
    if (!info) return
    setHooksStatus('removing')
    try {
      const r = await api.uninstallClaudeHooks()
      setInfo({ ...info, hooks: r.view.hooks })
      setHooksStatus('idle')
    } catch {
      setHooksStatus('error')
    }
  }

  const [todoStatus, setTodoStatus] = useState<'idle' | 'saving' | 'error'>('idle')
  async function saveTodoTools(enabled: boolean): Promise<void> {
    if (!info) return
    setTodoStatus('saving')
    try {
      const r = await api.setTodoTools(enabled)
      setInfo({ ...info, todoTools: r.view.todoTools })
      setTodoStatus('idle')
    } catch {
      setTodoStatus('error')
    }
  }

  async function saveDays(value: number): Promise<void> {
    if (!info) return
    setStatus('saving')
    try {
      const r = await api.setCleanupPeriodDays(value)
      setInfo({ ...info, ...r.view })
      setDays(String(r.view.cleanupPeriodDays))
      setBackup(r.backup)
      setStatus('saved')
    } catch {
      setStatus('error')
    }
  }

  const parsedDays = /^\d+$/.test(days.trim()) ? Number(days.trim()) : null
  const daysValid = parsedDays !== null && info != null && parsedDays >= 1 && parsedDays <= info.keepForeverDays
  const daysDirty = info != null && parsedDays !== info.cleanupPeriodDays
  // the two Silos hooks, each installed / broken / missing (settings.ts HookWiring)
  const hooks = info ? [info.hooks.briefing, info.hooks.cronGate] : []

  return (
    <Section
      title="Claude Code"
      description="The engine every Claude agent runs on, in consoles and chats alike. It cleans old transcripts from disk; Silos keeps its own history and routines — the retention below decides whether the transcripts under them survive."
    >
      <HarnessRow status={harness} />
      {upgrades ? <UpgradeRow initial={upgrades} /> : null}
      {info === undefined ? (
        <SettingRow label="Transcript retention" hint="Reading settings.json…" />
      ) : info === null ? (
        <SettingRow label="Transcript retention" hint={<span className="text-terracotta-strong">Could not read ~/.claude/settings.json.</span>} />
      ) : (
        <>
          <SettingRow
            label={<label htmlFor="cc-retention">Transcript retention (days)</label>}
            hint={
              <>
                {info.cleanupPeriodDays < info.keepForeverDays ? (
                  <>
                    Claude Code deletes transcripts after <span className="font-mono">{info.cleanupPeriodDays}</span> idle days
                    {info.explicit ? '' : ' — its default, not set'}.
                  </>
                ) : (
                  <>Kept (~{Math.round(info.cleanupPeriodDays / 365)} years).</>
                )}
                {status === 'saved' ? ` Saved${backup ? ` · backup: ${backup}` : ''}.` : ''}
                {status === 'error' ? <span className="text-terracotta-strong"> Could not write settings.json.</span> : null}
              </>
            }
          >
            <span className="flex items-center gap-2">
              <input
                id="cc-retention"
                type="number"
                min={1}
                max={info.keepForeverDays}
                value={days}
                onChange={(e) => setDays(e.target.value)}
                disabled={status === 'saving'}
                className="w-20 rounded-md border border-line bg-panel px-2 py-1 text-right font-mono text-xs text-ink"
              />
              <button
                type="button"
                onClick={() => {
                  if (parsedDays !== null) void saveDays(parsedDays)
                }}
                disabled={status === 'saving' || !daysValid || !daysDirty}
                className={QUIET_BTN}
              >
                {status === 'saving' ? 'Saving…' : 'Save'}
              </button>
              {info.cleanupPeriodDays < info.keepForeverDays ? (
                <button type="button" onClick={() => void saveDays(info.keepForeverDays)} disabled={status === 'saving'} className={QUIET_BTN}>
                  Keep forever
                </button>
              ) : null}
            </span>
          </SettingRow>
          <SettingRow
            label="Checklist on current models"
            hint={
              <>
                The engine ships its checklist (TaskCreate) on only for 4.x models — on the current 5 family a conversation shows no step list. On writes the
                documented <span className="font-mono">CLAUDE_CODE_ENABLE_TODO_TOOLS=1</span> under <span className="font-mono">env</span> in{' '}
                <span className="font-mono">~/.claude/settings.json</span>, for every Claude Code session on this machine; off removes only that key.
                {todoStatus === 'error' ? <span className="text-terracotta-strong"> Could not write settings.json.</span> : null}
              </>
            }
          >
            <button type="button" onClick={() => void saveTodoTools(!info.todoTools)} disabled={todoStatus === 'saving'} className={QUIET_BTN}>
              {todoStatus === 'saving' ? 'Saving…' : info.todoTools ? 'On — turn off' : 'Off — turn on'}
            </button>
          </SettingRow>
          <SettingRow
            label="Silos hooks"
            hint={
              <>
                Installing adds two entries to <span className="font-mono">~/.claude/settings.json</span> that every Claude Code session on this machine runs:
                the Silos briefing at session start, and a gate that sends an agent’s recurring crons to Silos automations (in sessions you start yourself only
                durable ones — /loop keeps working).
                {hooks.includes('broken') ? (
                  <span className="text-terracotta-strong">
                    {' '}
                    {hooks.every((h) => h === 'broken') ? 'Both hooks point' : 'A hook points'} at a script that is no longer there (the Silos folder moved?) —
                    every session logs a hook error until you repair it.
                  </span>
                ) : null}
                {hooksStatus === 'error' ? <span className="text-terracotta-strong"> Could not write settings.json.</span> : null}
              </>
            }
          >
            <span className="flex items-center gap-2">
              {hooks.every((h) => h === 'installed') ? (
                <span className="text-xs text-ink-2">✓ installed</span>
              ) : (
                <button
                  type="button"
                  onClick={() => void installHooks()}
                  disabled={hooksStatus === 'saving' || hooksStatus === 'removing'}
                  className={QUIET_BTN}
                >
                  {hooksStatus === 'saving'
                    ? 'Installing…'
                    : hooks.includes('broken')
                      ? 'Repair hooks'
                      : hooks.includes('installed')
                        ? 'Install missing hook'
                        : 'Install hooks'}
                </button>
              )}
              {hooks.some((h) => h !== 'missing') ? (
                <button
                  type="button"
                  onClick={() => void uninstallHooks()}
                  disabled={hooksStatus === 'saving' || hooksStatus === 'removing'}
                  className={QUIET_BTN}
                >
                  {hooksStatus === 'removing' ? 'Removing…' : 'Uninstall'}
                </button>
              ) : null}
            </span>
          </SettingRow>
          <p className="mt-3 truncate font-mono text-[11px] text-ink-2" title={info.path}>
            {info.path}
          </p>
        </>
      )}
      <EngineChanges />
    </Section>
  )
}

// What the engine changed in its own configuration (GET /api/seals
// `pageLines`, the seal's cache keeps the last 50): a settings file where only
// its own keys moved (an «Always allow»), a plugin it moved to another
// version. Both are Claude Code's — its settings files and its plugin record —
// so they live under its section: one house, quiet, dated, newest first; no
// Needs-you row, no badge, nothing at all when there are none. An engine
// auto-update is seen here and nowhere else.
const CHANGES_AT_REST = 5
function EngineChanges() {
  const [lines, setLines] = useState<EnginePageLine[]>([])
  const [all, setAll] = useState(false)
  useEffect(() => {
    let cancelled = false
    Promise.resolve(api.seals.pageLines())
      .then((v) => {
        if (!cancelled) setLines(Array.isArray(v) ? [...v].reverse() : [])
      })
      .catch(() => {
        /* unread: the list simply isn't drawn */
      })
    return () => {
      cancelled = true
    }
  }, [])
  if (lines.length === 0) return null
  const now = Date.now()
  const shown = all ? lines : lines.slice(0, CHANGES_AT_REST)
  return (
    <div data-testid="engine-changes" className="mt-5 border-t border-line pt-3">
      <div className="text-sm text-ink">Changed by the engine itself</div>
      <ul className="mt-1.5 flex flex-col gap-1">
        {shown.map((l, i) => {
          const at = relTimeOf(l.at, now)
          return (
            <li key={`${l.at}:${i}`} className="flex min-w-0 items-baseline gap-2 text-xs leading-relaxed text-ink-2">
              <span className="min-w-0 truncate" title={l.kind === 'engineKeys' ? l.file : l.plugin}>
                {changeWords(l)}
              </span>
              {at ? <span className="shrink-0 tabular-nums text-ink-3">{at}</span> : null}
            </li>
          )
        })}
      </ul>
      {lines.length > CHANGES_AT_REST ? (
        <button type="button" onClick={() => setAll((v) => !v)} className="mt-1.5 text-xs text-ink-3 hover:text-ink">
          {all ? 'Show fewer' : `${lines.length - CHANGES_AT_REST} earlier ›`}
        </button>
      ) : null}
    </div>
  )
}

// «superpowers 7.0.1 → 7.0.2» · «permissions.allow in docs-site/.claude/settings.local.json»
function changeWords(l: EnginePageLine): string {
  if (l.kind === 'pluginVersion') return l.text
  const where =
    l.folder !== '' && l.file.startsWith(`${l.folder}/`) ? `${l.folder.split('/').filter(Boolean).pop() ?? l.folder}${l.file.slice(l.folder.length)}` : l.file
  return `${l.keys.join(', ')} in ${where}`
}

// Every other engine (GET /api/harness `others` — today OpenCode), same row
// anatomy as Claude Code's. Update runs its own command (`opencode
// upgrade`); there is no published-latest lookup, so the button is always
// there while the engine is installed.
function EngineSection({
  status,
  descriptor,
  compat,
  upgrades,
}: {
  status: OtherHarnessStatus
  descriptor: HarnessDescriptor
  compat?: EngineCompat | null
  upgrades?: EngineSwitch | null
}) {
  const [version, setVersion] = useState(status.version)
  const [state, setState] = useState<'idle' | 'updating' | 'error'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<HarnessUpdate | null>(null)

  async function update(): Promise<void> {
    setState('updating')
    setError(null)
    try {
      const r = await api.updateHarness(status.harness)
      setDone(r)
      if (r.after) setVersion(r.after)
      setState('idle')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setState('error')
    }
  }

  return (
    <Section title={status.name} description={descriptor.ui.settingsAbout ?? undefined}>
      {version === null ? (
        <SettingRow
          label="Version"
          hint={
            <>
              <span className="block">{`${status.name} not installed`}</span>
              <CompatLine compat={compat} />
            </>
          }
        />
      ) : (
        <SettingRow
          label="Version"
          hint={
            <>
              <span className="block">
                {status.name} {mono(version)}
                {status.path ? (
                  <>
                    {' '}
                    · <span className="font-mono">{status.path}</span>
                  </>
                ) : null}
              </span>
              {done ? (
                done.after && done.after !== done.before ? (
                  <span className="block">
                    Updated to {mono(done.after)}
                    {`. New ${status.name} consoles use it; open ones keep theirs until they restart.`}
                  </span>
                ) : (
                  <span className="block">
                    {done.after ? (
                      <>
                        {`Already the newest — ${descriptor.ui.updateLabel ?? `${status.name} update`} found nothing newer than `}
                        {mono(done.after)}.
                      </>
                    ) : (
                      `${descriptor.ui.updateLabel ?? `${status.name} update`} finished; the version could not be read.`
                    )}
                  </span>
                )
              ) : null}
              {done ? null : <CompatLine compat={compat} />}
              {state === 'error' ? <span className="block text-terracotta-strong">Update failed — {error}</span> : null}
            </>
          }
        >
          <button type="button" onClick={() => void update()} disabled={state === 'updating'} className={QUIET_BTN}>
            {state === 'updating' ? 'Updating…' : 'Update'}
          </button>
        </SettingRow>
      )}
      {version !== null && upgrades ? <UpgradeRow initial={upgrades} /> : null}
    </Section>
  )
}

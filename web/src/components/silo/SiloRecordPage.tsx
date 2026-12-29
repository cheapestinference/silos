// SiloRecordPage.tsx — the derived `record` surface of every kind (Task 8):
// one record's whole envelope in the standard's voice. Identity as the title,
// the state always as its plain-word label, anchors as links to their hubs,
// typed fields as the server already said them (money as money), preserved
// extras folded, children with their own envelopes, the owner's overlay with
// its conflict gesture, the needs-you entries this record fires with their
// dispatchable actions (set-field with an honest CAS 409, ack, message with
// the filled template shown before sending — Send it to the inbox, or make
// it a task for the producer), and the STORY: the journal's
// observed transitions («arrived paid» ≠ «was paid here») plus the kernel's
// action events, in one timeline. Nothing here knows a silo by name.
import { forgetSignIn } from '../../lib/frame-src'
import { useOtherPeople, usePeople } from '../../hooks/usePeople'
import { openInsideSilos, siloVerbTab, verbTab } from '../../lib/verb-tab'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { STATE_DOT } from '../AppFacts'
import { useStore } from '../../store'
import { EngineRow } from './EngineRow'
import { AppMachines } from '../AppMachines'
import { AppUpdate } from '../AppUpdate'
import { useMachinesCurrent } from '../../hooks/useMachinesCurrent'
import { useAppsGiven } from '../../hooks/useAppsGiven'
import { Failure, progressOf, StartStages } from '../AppStages'
import { SecretField } from '../SecretField'
import { Fact, PageHeader } from '../PageHeader'
import { ConfirmButton } from '../ConfirmButton'
import { siloCrumb, SiloSeal, silosCrumb } from './SiloPage'
import { api, ApiError, type InstanceEngine } from '../../lib/api'
import { FileViewer } from '../FileViewer'
import {
  agentWord,
  anchorLinks,
  editorFor,
  siloName,
  fillTemplate,
  parseEdit,
  momentWord,
  producerAgent,
  overlayRows,
  proposalWords,
  stateWord,
  storyOf,
  valueWord,
} from '../../lib/silo-view'
import { refreshTasks } from '../../hooks/useTasks'
import { useDarkMode } from '../Sidebar'
import { waitForSession } from '../tasks/TaskMode'
import { surfaceOfAgent } from '../../lib/give'
import { taskPageOfKey } from '../../lib/task-origin'
import { PLANS_SILO } from '../../lib/plan-record'
import { identityWords, labelOfKey, type TaskView } from '../../lib/tasks'
import { useTasks } from '../../hooks/useTasks'
import type { SiloProposalView, SiloRecordDetail } from '../../lib/types'

// A writable field the manifest gives no value list: edited in place, the
// same set-field the state select dispatches (CAS version riding along, a
// 409 said and re-read by the page). Text-shaped types as text, money as its
// amount with the record's currency kept, yes/no as a choice; what can't be
// typed honestly stays read-only and says why (lib/silo-view.ts editorFor).
function InlineEdit({
  field,
  clearable,
  onSave,
}: {
  field: { name: string; type: string; value: unknown; text: string }
  clearable: boolean
  onSave: (value: unknown) => Promise<void>
}) {
  const editor = editorFor(field)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [why, setWhy] = useState<string | null>(null)
  const label = field.name.split('.').pop() ?? field.name
  if (editor.kind === 'none') {
    return (
      <span className="break-words" title={editor.why}>
        {field.text}
      </span>
    )
  }
  if (editor.kind === 'boolean') {
    return (
      <select
        aria-label={`Set ${field.name}`}
        value={editor.initial ? 'true' : 'false'}
        onChange={(e) => void onSave(e.target.value === 'true')}
        className="rounded border border-line bg-panel px-1 py-0.5 text-[12.5px]"
      >
        <option value="true">yes</option>
        <option value="false">no</option>
      </select>
    )
  }
  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => {
          setDraft(editor.initial)
          setWhy(null)
          setEditing(true)
        }}
        className="group/e inline-flex max-w-full items-baseline gap-2 text-left"
        aria-label={`Edit ${field.name}`}
      >
        <span className="break-words">{field.text}</span>
        <span className="font-mono text-[10px] text-ink-3 group-hover/e:text-terracotta-strong">edit</span>
      </button>
    )
  }
  const save = async (): Promise<void> => {
    const r = parseEdit(editor, draft, clearable)
    if (!r.ok) {
      setWhy(r.reason)
      return
    }
    setEditing(false)
    await onSave(r.value)
  }
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <input
        autoFocus
        aria-label={`New ${label}`}
        value={draft}
        inputMode={editor.kind === 'money' ? 'decimal' : undefined}
        placeholder={editor.kind === 'text' ? editor.placeholder : ''}
        onChange={(e) => {
          setDraft(e.target.value)
          setWhy(null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setEditing(false)
        }}
        className={`min-w-0 rounded border border-line bg-panel px-1.5 py-0.5 text-[12.5px] outline-none focus:border-terracotta/60 ${editor.kind === 'money' ? 'w-28 text-right tabular-nums' : 'w-full max-w-[32ch]'}`}
      />
      {editor.kind === 'money' ? <span className="font-mono text-[11px] text-ink-2">{editor.currency}</span> : null}
      <button type="submit" className="text-[11px] font-medium text-terracotta-strong hover:underline">
        Save
      </button>
      <button type="button" onClick={() => setEditing(false)} className="text-[11px] text-ink-2 hover:text-ink">
        Cancel
      </button>
      {why ? (
        <span role="alert" className="w-full text-[11.5px] text-terracotta-strong">
          {why}
        </span>
      ) : null}
    </form>
  )
}

// The add form of a sub-kind the owner may append to (append-item): one input
// per text field the sub-kind declares — a note's text. The draft is cleared
// only once the write lands: a note lost to a failed write is the owner's
// typing gone (the page says why).
function AppendForm({
  collection,
  fields,
  onAdd,
  says,
}: {
  collection: string
  fields: Array<{ name: string; required: boolean; max: number | null }>
  onAdd: (values: Record<string, string>) => Promise<boolean>
  // what the box says instead of «Add a note» — a closed task of an agent in
  // play: «Write to X — reopens it» (the owner's note reopens it —
  // the same words as the task page)
  says?: string
}) {
  const [draft, setDraft] = useState<Record<string, string>>({})
  const one = collection.replace(/s$/, '')
  if (fields.length === 0) return null
  const ready = fields.every((f) => !f.required || (draft[f.name] ?? '').trim() !== '')
  return (
    <form
      className="mt-2 flex flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (!ready) return
        void onAdd(draft).then((ok) => {
          if (ok) setDraft({})
        })
      }}
    >
      {fields.map((f) => (
        <input
          key={f.name}
          aria-label={fields.length === 1 ? (says ?? `Add a ${one}`) : `${one} ${f.name}`}
          value={draft[f.name] ?? ''}
          maxLength={f.max ?? undefined}
          placeholder={fields.length === 1 ? (says ?? `Add a ${one}`) : f.name}
          onChange={(e) => setDraft((d) => ({ ...d, [f.name]: e.target.value }))}
          className="min-w-0 flex-1 rounded border border-line bg-panel px-2 py-1 text-[13px] outline-none focus:border-terracotta/60"
        />
      ))}
      <button
        type="submit"
        disabled={!ready}
        className="shrink-0 rounded-full border border-line px-2.5 py-0.5 text-[11px] text-ink-2 hover:border-terracotta hover:text-terracotta-strong disabled:opacity-50"
      >
        Add {one}
      </button>
    </form>
  )
}

function Act({ onClick, children, primary = false }: { onClick: () => void; children: string; primary?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        primary
          ? 'shrink-0 rounded-full border border-terracotta/40 bg-terracotta-soft px-2.5 py-0.5 text-[11px] font-medium text-terracotta-strong hover:border-terracotta'
          : 'shrink-0 text-[11px] text-ink-2 underline-offset-2 hover:text-terracotta-strong hover:underline'
      }
    >
      {children}
    </button>
  )
}

// one part of an app's page: its name beside it at a desk, above it on a phone
function AppSection({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  return (
    <section data-testid={testId} className="grid gap-x-6 gap-y-3 py-5 md:grid-cols-[11rem_minmax(0,1fr)]">
      <h2 className="font-display text-[18px] leading-tight text-ink">{title}</h2>
      <div className="min-w-0">{children}</div>
    </section>
  )
}

function SectionLabel({ children }: { children: string }) {
  return (
    <div className="flex items-center gap-3">
      <h3 className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-3">{children}</h3>
      <span aria-hidden="true" className="h-px flex-1 bg-line" />
    </div>
  )
}

// a task's record key (<plan key>/tasks/<id>) as people say it: its label
// in the reading (`<project>#t3` on the project's list), else plan#id
function taskRefOf(key: string, tasks: readonly TaskView[]): string {
  return key.lastIndexOf('/tasks/') <= 0 ? key : labelOfKey(tasks, key)
}

// opening an app and signing in to it are not things that happened to it
const SIGN_INS: ReadonlySet<string> = new Set(['signin-instance', 'open-instance'])

export function SiloRecordPage({ siloId, recordKey }: { siloId: string; recordKey: string }) {
  const changePage = useStore((s) => s.changePage)
  const taskReading = useTasks()
  // the silo's name before the record has answered — the crumb never jumps
  const siloLabel = useStore((s) => {
    const d = s.silos.find((x) => x.id === siloId)
    return d ? siloName(d) : siloId
  })
  // the list view of this record's kind, when it is not the silo's first (its crumb goes back there)
  const lists = useStore((s) => s.silos.find((x) => x.id === siloId)?.lists)
  const selectAgent = useStore((s) => s.selectAgent)
  const agents = useStore((s) => s.agents)
  const openSession = useStore((s) => s.openSession)
  const [dark] = useDarkMode()
  // who «Make it a task for X ›» names (the server picks the same one)
  const descriptor = useStore((s) => s.silos.find((x) => x.id === siloId))
  const producer = useMemo(() => producerAgent(descriptor, agents), [descriptor, agents])
  const siloTick = useStore((s) => s.siloTick)
  const [detail, setDetail] = useState<SiloRecordDetail | null>(null)
  const [proposals, setProposals] = useState<SiloProposalView[]>([])
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [extraOpen, setExtraOpen] = useState(false)
  const [viewerPath, setViewerPath] = useState<string | null>(null)
  // the message composer: which template is chosen (index), filled preview shown
  const [templateIdx, setTemplateIdx] = useState<number | null>(null)
  // what the last send / make-task did, in plain words
  const [sentNote, setSentNote] = useState<string | null>(null)
  const [making, setMaking] = useState(false)

  const load = useCallback(async (): Promise<void> => {
    try {
      const d = await api.silos.record(siloId, recordKey)
      setDetail(d)
      setError(null)
      try {
        setProposals((await api.silos.proposals(siloId)).filter((p) => p.key === recordKey && p.status === 'pending'))
      } catch {
        setProposals([])
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setDetail(null)
    }
  }, [siloId, recordKey])

  useEffect(() => {
    void load()
  }, [load, siloTick])

  // Every action re-reads the record: the page never pretends a write it has
  // not seen land. A 409 is the CAS speaking — said in plain words, with the
  // fresh version already loaded for the retry.
  async function act(run: () => Promise<unknown>): Promise<void> {
    try {
      await run()
      setNotice(null)
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setNotice('Someone wrote this record first — re-read; your change was not applied. Try again.')
      else setNotice(e instanceof Error ? e.message : String(e))
    }
    await load()
  }

  // a message from a declared template; the answer says who got it. No
  // message wakes anyone: it waits in the inbox and
  // is read at the producer's next conversation
  async function send(template: number): Promise<void> {
    try {
      const r = await api.silos.message(siloId, recordKey, template)
      const to = (r && Array.isArray(r.to) ? r.to : []).map((id) => agentWord(agents, id))
      const who = to.join(', ') || 'the producer'
      setSentNote(`Sent to ${who} — it waits in the inbox; ${to.length > 1 ? 'each reads it at its' : `${who} reads it at its`} next conversation.`)
      setNotice(null)
    } catch (e) {
      setSentNote(null)
      setNotice(e instanceof Error ? e.message : String(e))
    }
    await load()
  }

  // «Make it a task for X ›» (what «Wake the producer now» became):
  // the filled template becomes a task of the producer in its project's
  // list. On its own: the server gives it (assigned) — said. Only when told:
  // nothing starts without the owner — so the page opens X with it, on the
  // surface «Open» goes to (give.ts surfaceOfAgent: its console when it has
  // one, chat when not), as «Give and open …» does.
  async function makeTask(template: number): Promise<void> {
    setMaking(true)
    setSentNote(null)
    let made: { name: string; ref: string } | null = null
    try {
      const r = await api.silos.makeTask(siloId, recordKey, template)
      const name = agentWord(agents, r.to)
      made = { name, ref: r.ref }
      refreshTasks()
      if (r.assigned) {
        setSentNote(`Given to ${name} — it starts on its own (${r.ref}).`)
      } else if (r.control === 'own') {
        setSentNote(`Made ${r.ref} for ${name}, but it wasn't handed over${r.why ? `: ${r.why}` : ''}.`)
      } else if (surfaceOfAgent(agents.find((a) => a.id === r.to)) === 'chat') {
        const w = await api.tasksTalk(r.taskKey)
        if (w.isNew) await waitForSession(w.folder, w.sessionId)
        setSentNote(`Made ${r.ref} for ${name} — opening ${name} with it.`)
        useStore.getState().setChatMode('chat')
        await openSession(w.folder, w.sessionId)
      } else {
        const w = await api.workOnTask(r.taskKey, dark ? 'dark' : 'light')
        const at = (w.mode === 'new' ? await waitForSession(w.folder, w.sessionId) : null) ?? { folder: w.folder, id: w.sessionId }
        setSentNote(`Made ${r.ref} for ${name} — opening ${name} with it.`)
        useStore.getState().setChatMode('console')
        await openSession(at.folder, at.id)
        if (w.warn) useStore.setState({ error: `Started — but ${w.warn}.` })
      }
      setNotice(null)
    } catch (e) {
      const words = e instanceof Error ? e.message : String(e)
      // made, but its conversation did not open: the task stands — say so
      setNotice(made ? `${made.ref} was made for ${made.name}, but ${made.name} did not open: ${words}` : words)
    } finally {
      setMaking(false)
    }
    await load()
  }

  // an app's own page (a silo that brings an app with a door): drawn for a
  // person — what it asks, what it runs on and works on and who reaches it,
  // the record folded under Details, Retire last
  const appPage = (descriptor?.doors?.length ?? 0) > 0 && recordKey.startsWith('platform/')
  const states = useMemo(() => detail?.kind.states ?? [], [detail])
  // an app's history in a person's words: no verb names, no «seen at», no
  // first sighting of the record — and the sign-ins did not happen to it
  const story = useMemo(() => {
    if (!detail) return []
    if (!appPage) return storyOf(detail.history, detail.events, states, momentWord)
    return storyOf(
      detail.history.filter((l) => l.event !== 'appeared' && l.event !== 'baseline'),
      detail.events.filter((e) => !SIGN_INS.has(String(e.detail?.name))),
      states,
      momentWord,
    ).map((l) => ({ ...l, text: l.source === 'journal' ? l.text.replace(/ · seen .*$/, '') : l.text.replace(/^[a-z]+(-[a-z]+)+: /, '') }))
  }, [detail, states, appPage])
  const overlay = useMemo(() => (detail ? overlayRows(detail) : []), [detail])
  const conflicts = overlay.filter((o) => o.conflict !== null)
  const anchors = detail ? anchorLinks(detail.record.anchors) : []
  // a closed plan TASK of an agent in play: the owner's note reopens it in
  // its own write — the box says so, by its name
  const reopensOnNote = (() => {
    if (!detail || siloId !== PLANS_SILO || !recordKey.includes('/tasks/')) return null
    if (detail.record.state !== 'done' && detail.record.state !== 'cancelled') return null
    const owner = (detail.value as Record<string, unknown> | undefined)?.owner
    const who = agents.find((a) => a.id === owner && !a.archived)
    return who ? who.name : null
  })()
  const setFieldAction = detail?.actions.find((a) => a.verb === 'set-field')
  // an owner-writable field that is not among the kind's declared fields —
  // the state usually, which lives in the envelope — still needs its row,
  // or the one action the silo declares would have no home on the page
  const writableExtras = (setFieldAction?.fields ?? [])
    .filter((w) => !(detail?.fields ?? []).some((f) => f.name === w.name))
    .map((w) => {
      // not a declared field: the state lives in the envelope; anything else
      // reads from what the file carries (extra), said as text
      const raw = w.name === 'state' ? (detail?.record.state ?? null) : (detail?.extra[w.name] ?? null)
      return {
        name: w.name,
        type: 'string',
        value: raw,
        text:
          w.name === 'state'
            ? (detail?.record.stateLabel ?? '—')
            : typeof raw === 'string' && raw !== ''
              ? raw
              : raw == null || raw === ''
                ? '—'
                : JSON.stringify(raw),
      }
    })
  // the kernel-verbs the silo declares on this kind (catalogs.md
  // «Kernel-verbs»): each door says the catalog's word, shows only where its
  // `when` holds for this record (`applies`), and its guard field — the
  // kernel's own bookkeeping for that door, never the record's voice — stays
  // out of the field list: the door is how it speaks
  const kernelVerbs = (detail?.actions ?? []).filter((a) => a.verb === 'kernel-verb' && typeof a.name === 'string')
  const guards = new Set(kernelVerbs.flatMap((a) => (a.guard ? [a.guard] : [])))
  const [verbBusy, setVerbBusy] = useState<string | null>(null)
  const [verbSaid, setVerbSaid] = useState<{ words: string; failed: boolean } | null>(null)
  // what a gesture answered is about the state it left: once the state moves
  // past it, the page's own status says where it is
  const said = useRef<string | null>(null)
  const stateNow = detail?.record.state ?? null
  useEffect(() => {
    if (said.current !== null && stateNow !== said.current) setVerbSaid((v) => (v?.failed ? v : null))
    said.current = stateNow
  }, [stateNow])
  // the door reads the catalog's pending word («Stopping…») from the
  // confirm until the answer AND the re-read record — never a mute button
  // an app instance with a door (the record says `door`): it opens inside
  // Silos, on Silos' own page for it — never a tab of its own
  const doorApp = (() => {
    const v = (n: string): unknown => detail?.fields.find((f) => f.name === n)?.value ?? detail?.extra[n]
    const app = v('app')
    return v('door') === true && typeof app === 'string' ? app : null
  })()
  async function runVerb(name: string): Promise<void> {
    setVerbBusy(name)
    setVerbSaid(null)
    const tab = doorApp !== null ? verbTab(false) : siloVerbTab(siloId, kernelVerbs.find((a) => a.name === name)?.opens)
    try {
      const r = await api.silos.kernelVerb(siloId, { key: recordKey, name })
      // «Open» here always signs in again: it is what to press when the app
      // says nobody is signed in
      if (name === 'open-instance' && doorApp !== null) forgetSignIn(siloId, doorApp)
      if (openInsideSilos(tab, siloId, name, r.url, doorApp)) return
      tab.go(r.url)
      // an app's page says what happened by its own state: only a refusal or
      // a half-done gesture is kept
      if (!appPage || r.outcome === 'partial') setVerbSaid({ words: r.says, failed: r.outcome === 'partial' })
    } catch (e) {
      tab.close()
      setVerbSaid({ words: e instanceof Error ? e.message : String(e), failed: true })
    }
    try {
      await load()
    } finally {
      setVerbBusy(null)
    }
  }
  // signing in from another device: a link to take there, made when asked
  const address = usePeople().view?.address ?? null
  // a link to this machine's own loopback name opens nowhere else
  const reachable = address !== null || !['127.0.0.1', 'localhost', '[::1]'].includes(window.location.hostname)
  const [deviceLink, setDeviceLink] = useState<{ of: string; url: string } | null>(null)
  const [copied, setCopied] = useState(false)
  async function linkForDevice(): Promise<void> {
    setVerbBusy('signin-instance')
    setVerbSaid(null)
    setCopied(false)
    try {
      const r = await api.silos.kernelVerb(siloId, { key: recordKey, name: 'signin-instance' })
      if (r.url) setDeviceLink({ of: recordKey, url: new URL(r.url, address ?? window.location.origin).href })
      else setVerbSaid({ words: r.says, failed: true })
    } catch (e) {
      setVerbSaid({ words: e instanceof Error ? e.message : String(e), failed: true })
    } finally {
      setVerbBusy(null)
    }
  }
  // an app instance (it carries upgrade-instance): its upgrade switch is
  // set here, on its page — the operator's, never the manifest's
  const switchable = kernelVerbs.some((a) => a.name === 'upgrade-instance')
  // the further targets its app declares: offers the owner takes here
  // («Also run it on Railway»), never an instance Silos makes by itself
  const [offers, setOffers] = useState<Array<{ target: string; where: string; placed: boolean; state?: string; bills?: string }>>([])
  useEffect(() => {
    if (!switchable) return
    let live = true
    api.silos
      .offers(siloId, recordKey)
      .then((r) => {
        if (live) {
          setOffers(r.offers)
          setEngines(r.engines ?? [])
          setReach(r.reach ?? null)
        }
      })
      .catch(() => {
        if (live) setOffers([])
      })
    return () => {
      live = false
    }
  }, [switchable, siloId, recordKey, detail?.version, siloTick])
  // the engines its app starts, and which of the owner's accounts each runs on
  const [engines, setEngines] = useState<InstanceEngine[]>([])
  async function giveAccount(engine: string, account: string | null, model?: string): Promise<void> {
    try {
      const r = await api.silos.setAccount(siloId, { key: recordKey, engine, account, ...(model !== undefined ? { model } : {}) })
      setVerbSaid({ words: r.says, failed: false })
      setEngines((await api.silos.offers(siloId, recordKey)).engines ?? [])
    } catch (e) {
      setVerbSaid({ words: e instanceof Error ? e.message : String(e), failed: true })
    }
  }
  // the machines the app says it works on, where it says any
  const given = useAppsGiven(switchable).data?.apps.find((a) => recordKey === `platform/${a.id}` && a.silo === siloId)
  useMachinesCurrent(given?.saysMachines === true)
  // who reaches its door from outside this machine
  const [reach, setReach] = useState<'owner' | 'app' | null>(null)
  const others = useOtherPeople()
  // opening it to anyone with the address is asked about first
  const [widening, setWidening] = useState(false)
  async function changeReach(to: 'owner' | 'app'): Promise<void> {
    setWidening(false)
    try {
      const r = await api.silos.setReach(siloId, { key: recordKey, reach: to })
      setVerbSaid({ words: r.says, failed: false })
      setReach(to)
    } catch (e) {
      setVerbSaid({ words: e instanceof Error ? e.message : String(e), failed: true })
    }
  }
  async function place(target: string, yes: boolean): Promise<void> {
    try {
      const r = await api.silos.place(siloId, { key: recordKey, target, place: yes })
      setVerbSaid({ words: r.says, failed: false })
      setOffers((await api.silos.offers(siloId, recordKey)).offers)
    } catch (e) {
      setVerbSaid({ words: e instanceof Error ? e.message : String(e), failed: true })
    }
  }
  const messageAction = detail?.actions.find((a) => a.verb === 'message-agent')
  const canAck = detail?.actions.some((a) => a.verb === 'ack') ?? false
  const extraEntries = detail ? Object.entries(detail.extra) : []
  const folderAnchor = anchors.find((a) => a.hub === 'folder')?.value ?? null

  const openAnchor = (hub: string, value: string): void => {
    if (hub === 'agent') {
      if (agents.some((a) => a.id === value)) selectAgent(value)
    } else if (hub === 'folder') {
      changePage({ kind: 'project', folder: value })
    } else if (hub === 'task') {
      // a record hung from a plan task: its key is <plan key>/tasks/<id>
      const cut = value.lastIndexOf('/tasks/')
      if (cut > 0) changePage({ kind: 'task', plan: value.slice(0, cut), task: value.slice(cut + '/tasks/'.length) })
    } else if (hub === 'conversation') {
      // a conversation anchor carries '<folder>/<id>' — opened best-effort
      const cut = value.lastIndexOf('/')
      if (cut > 0) void useStore.getState().openSession(value.slice(0, cut), value.slice(cut + 1))
    }
  }

  // an attachment opens in the existing viewer when its project is known
  const attachmentPath = (rel: string): string | null => {
    if (rel.startsWith('/')) return rel
    return folderAnchor ? `${folderAnchor}/${rel}` : null
  }
  const ownKind = detail?.kind.name.slice(siloId.length + 1)
  const backView = (lists ?? []).findIndex((l) => l.kind === ownKind) > 0 ? lists!.find((l) => l.kind === ownKind)!.id : null

  // one declared verb of this record, as its button
  const applying = kernelVerbs.filter((a) => a.applies)
  const verbButton = (a: (typeof kernelVerbs)[number], primary = false): ReactNode => {
    const look = primary
      ? 'flex items-center gap-1.5 rounded-lg bg-ink px-3.5 py-1.5 text-[13px] font-medium text-canvas hover:bg-ink/85 disabled:opacity-50'
      : 'flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-[13px] text-ink-2 hover:border-terracotta hover:text-terracotta-strong disabled:opacity-50'
    // after a failure the same start is another try, and it is the next step
    const said =
      appPage && a.name === 'start-instance' && appState === 'failed'
        ? 'Try again'
        : appPage && a.name === 'start-instance' && appState === 'retired'
          ? 'Add it again'
          : (a.says ?? a.name!)
    if (verbBusy === a.name)
      return (
        <span
          key={a.name}
          role="status"
          data-testid="silo-verb-pending"
          className="flex items-center gap-1.5 rounded-lg border border-terracotta/40 bg-terracotta-soft px-3 py-1.5 text-[13px] text-terracotta-strong"
        >
          <span aria-hidden="true" className="inline-block size-[6px] rounded-full bg-terracotta motion-safe:animate-pulse" />
          {a.pending ?? `${said}…`}
        </span>
      )
    // starting destroys nothing, and an app's Open and sign-in link are doors: one click
    if (a.name === 'start-instance' || (appPage && (a.name === 'open-instance' || a.name === 'signin-instance'))) {
      return (
        <button key={a.name} type="button" onClick={() => void runVerb(a.name!)} disabled={verbBusy !== null} className={look}>
          {said}
        </button>
      )
    }
    return (
      <ConfirmButton
        key={a.name}
        onConfirm={() => void runVerb(a.name!)}
        disabled={verbBusy !== null}
        confirmLabel={`${said} it — sure?`}
        className={look}
        armedClassName="flex items-center gap-1.5 rounded-lg border border-terracotta bg-terracotta-soft px-3 py-1.5 text-[13px] font-medium text-terracotta-strong"
      >
        {said}
      </ConfirmButton>
    )
  }
  const verbNamed = (name: string) => applying.find((a) => a.name === name)
  // an app's header holds what is done daily; a newer release is asked about
  // in the body, going back is under Details and retiring closes the page
  const upgradeVerb = appPage ? verbNamed('upgrade-instance') : undefined
  const rollbackVerb = appPage ? verbNamed('rollback-instance') : undefined
  const retireVerb = appPage ? verbNamed('retire-instance') : undefined
  // behind a door «Open» signs the owner in by itself: the sign-in link is
  // only for another device, said quietly where who reaches it is
  const signinVerb = appPage && doorApp !== null ? verbNamed('signin-instance') : undefined
  const headerVerbs = appPage ? applying.filter((a) => a !== upgradeVerb && a !== rollbackVerb && a !== retireVerb && a !== signinVerb) : applying
  const valueOf = (n: string): string | null => {
    const v = detail?.fields.find((f) => f.name === n)?.value ?? detail?.extra[n]
    return typeof v === 'string' && v !== '' ? v : null
  }
  const appState = appPage ? (detail?.record.state ?? null) : null
  const busyState = appState === 'starting' || appState === 'upgrading'
  const changedAt = Date.parse(valueOf('changedAt') ?? '')
  const appName = appPage ? valueOf('name') : null
  // an app's page says an ask only when it can be answered here: the rest is
  // said by its status line, its update and its upgrade
  const needsCards =
    !detail || (appPage && !canAck) ? null : (
      <>
        {detail.needsYou.map((n) => (
          <div key={n.entry} className="rounded-lg border border-line bg-panel px-3 py-2.5" data-testid="silo-needs-you">
            <p className="text-[13.5px] text-ink">
              <span className={`font-mono text-[11px] ${n.urgency === 'blocking' ? 'text-terracotta-strong' : 'text-ink-2'}`}>{n.urgency}</span>
              <span className="text-ink-2"> — this one is yours to do</span>
              {n.clears ? <span className="block font-mono text-[11px] text-ink-3">clears when {n.clears}</span> : null}
            </p>
            {canAck ? (
              <div className="mt-1.5">
                <Act onClick={() => void act(() => api.silos.ack(siloId, recordKey))}>Seen</Act>
              </div>
            ) : null}
          </div>
        ))}
      </>
    )
  // the sections, shared by the two layouts below
  const asksBlock =
    detail && (conflicts.length > 0 || proposals.length > 0 || (detail.needsYou.length > 0 && needsCards !== null)) ? (
      <div className="mt-5 flex flex-col gap-2">
        {conflicts.map((c) => (
          <div key={c.field} className="rounded-lg border border-terracotta/40 bg-terracotta-soft px-3 py-2.5" data-testid="silo-conflict">
            <p className="text-[13.5px] text-ink">
              you set <span className="font-mono text-[12.5px]">{c.field}</span> to <strong className="font-semibold">{valueWord(c.owner, states)}</strong>; the
              source now says <strong className="font-semibold">{valueWord(c.conflict!.sourceValue, states)}</strong>
              <span className="text-ink-2"> (it held {valueWord(c.base, states)} when you wrote)</span>
            </p>
            <div className="mt-1.5 flex items-center gap-3">
              <Act primary onClick={() => void act(() => api.silos.resolve(siloId, recordKey, c.field, 'keep-mine'))}>
                Keep mine
              </Act>
              <Act onClick={() => void act(() => api.silos.resolve(siloId, recordKey, c.field, 'take-source'))}>Take the source's</Act>
            </div>
          </div>
        ))}
        {proposals.map((p) => (
          <div key={p.id} className="rounded-lg border border-terracotta/40 bg-terracotta-soft px-3 py-2.5" data-testid="silo-proposal">
            <p className="text-[13.5px] text-ink">{proposalWords(p, states)}</p>
            {p.note ? <p className="mt-0.5 text-[12.5px] text-ink-2">{p.note}</p> : null}
            <div className="mt-1.5 flex items-center gap-3">
              <Act primary onClick={() => void act(() => api.silos.decideProposal(siloId, p.id, 'approve'))}>
                Approve
              </Act>
              <Act onClick={() => void act(() => api.silos.decideProposal(siloId, p.id, 'reject'))}>Reject</Act>
            </div>
          </div>
        ))}
        {needsCards}
      </div>
    ) : null
  const enginesBlock =
    engines.length > 0 ? (
      <div className="flex max-w-[26rem] flex-col gap-5">
        {engines.map((e) => (
          <EngineRow
            key={e.engine}
            e={e}
            onPick={(account, model) => giveAccount(e.engine, account, model)}
            onSignedIn={() => useStore.setState((s) => ({ siloTick: s.siloTick + 1 }))}
          />
        ))}
      </div>
    ) : null
  const machinesBlock =
    given?.machines !== undefined ? (
      <div className="max-w-[26rem] text-[13px]">
        <AppMachines a={given} />
      </div>
    ) : null
  const reachBlock =
    reach !== null ? (
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[13px] text-ink-2">
        <select
          aria-label="Who reaches it from outside this machine"
          data-testid="instance-reach-select"
          value={reach}
          onChange={(ev) => {
            if (ev.target.value === 'app') setWidening(true)
            else void changeReach('owner')
          }}
          className="rounded-lg border border-line bg-surface px-2 py-1 text-[13px] text-ink"
        >
          <option value="owner">{others > 0 ? `you and ${others} more ${others === 1 ? 'person' : 'people'}` : 'you'}, signed in to Silos</option>
          <option value="app">anyone with its address</option>
        </select>
        <span className="text-[12.5px]">
          {reach === 'owner'
            ? 'from outside this machine it opens only in a browser where you signed in to Silos — people you invite inside the app, and its phone app, cannot reach it'
            : 'its own sign-in is all that stands in front: for people you invite inside the app, or its phone app'}
        </span>
        {widening && reach === 'owner' ? (
          <div
            role="alertdialog"
            aria-label="Open it to anyone with its address?"
            data-testid="instance-reach-confirm"
            className="mt-1 w-full rounded-lg bg-terracotta-soft px-3 py-2.5 text-[13.5px] text-ink"
          >
            <p className="max-w-[58ch] text-pretty">
              Anyone who has its address reaches it from the internet, with only the app’s own sign-in in front — and an app like this runs commands on this
              machine.
            </p>
            <div className="mt-2 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => void changeReach('app')}
                className="rounded-lg border border-terracotta px-3 py-1.5 text-[13px] font-medium text-terracotta-strong"
              >
                Open it to anyone
              </button>
              <button type="button" autoFocus onClick={() => setWidening(false)} className="rounded-lg px-3 py-1.5 text-[13px] text-ink-2 hover:text-ink">
                Keep it to who it is
              </button>
            </div>
          </div>
        ) : null}
      </div>
    ) : null
  const deviceBlock = signinVerb ? (
    <div className="mt-2 text-[12.5px] text-ink-2" data-testid="instance-device-signin">
      {!reachable ? (
        <p className="text-ink-3">
          Another device cannot reach this machine yet:{' '}
          <button
            type="button"
            onClick={() => changePage({ kind: 'settings', tab: 'access' })}
            className="rounded-sm text-terracotta-strong underline-offset-2 hover:underline"
          >
            turn on remote sign-in
          </button>{' '}
          and publish it first.
        </p>
      ) : deviceLink?.of === recordKey ? (
        <div className="flex max-w-[34rem] flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <input
              readOnly
              aria-label="Sign-in link"
              value={deviceLink.url}
              onFocus={(e) => e.target.select()}
              className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 py-1 font-mono text-[11.5px] text-ink"
            />
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard
                  .writeText(deviceLink.url)
                  .then(() => setCopied(true))
                  .catch(() => {})
              }}
              className="shrink-0 rounded-lg border border-line px-2.5 py-1 text-[12.5px] text-ink hover:border-ink-3"
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="text-pretty">
            Open it in a browser on the other device{reach === 'owner' ? ' that is signed in to Silos' : ''}. Whoever opens it is signed in to {appName}, so
            send it only to yourself. Silos keeps no copy.
          </p>
        </div>
      ) : (
        <button
          type="button"
          disabled={verbBusy !== null}
          onClick={() => void linkForDevice()}
          className="rounded-sm text-terracotta-strong underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-terracotta disabled:opacity-50"
        >
          Sign in on another device
        </button>
      )}
    </div>
  ) : null
  const elsewhereBlock =
    offers.length > 0 ? (
      <ul className="flex flex-col gap-2">
        {offers.map((o) => (
          <li key={o.target} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[13px] text-ink-2">
            {o.placed ? (
              <>
                <span className="text-ink">
                  Also placed on {o.where}
                  {o.state && o.state !== 'absent' ? ` — ${o.state}` : ''}
                </span>
                <span className="text-[12.5px]">an instance of its own there, with an address of its own</span>
                <Act onClick={() => changePage({ kind: 'silo', id: siloId, recordKey: `platform/${siloId}~${String(valueOf('app'))}~${o.target}` })}>
                  Its page
                </Act>
                {o.state === 'absent' ? <Act onClick={() => void place(o.target, false)}>Take back</Act> : null}
              </>
            ) : (
              <>
                <ConfirmButton
                  onConfirm={() => {
                    void place(o.target, true)
                  }}
                  className="rounded-lg border border-line px-3 py-1.5 text-[13px] text-ink-2 hover:border-terracotta hover:text-terracotta"
                  armedClassName="rounded-lg border border-terracotta bg-terracotta-soft px-3 py-1.5 text-[13px] font-medium text-terracotta"
                >
                  Also run it on {o.where}
                </ConfirmButton>
                <span className="text-[12.5px]">kept apart from Silos, at an address of its own{o.bills ? ` — ${o.bills}` : ''}</span>
              </>
            )}
          </li>
        ))}
      </ul>
    ) : null
  // the upgrade switch, in the open on an app's page: a newly added app
  // updates by itself, and this is where that changes
  const upgrades = detail?.fields.find((f) => f.name === 'upgrades')?.value
  const updatesBlock =
    appPage && switchable ? (
      <select
        aria-label="Updates"
        data-testid="instance-upgrades"
        value={typeof upgrades === 'string' ? upgrades : (given?.upgrades ?? 'manual')}
        onChange={(e) =>
          void act(async () => setVerbSaid({ words: (await api.silos.setUpgrades(siloId, { key: recordKey, upgrades: e.target.value })).says, failed: false }))
        }
        className="max-w-full rounded-lg border border-line bg-surface px-2 py-1 text-[13px] text-ink"
      >
        <option value="auto">by itself — Silos updates it, and goes back if it does not answer</option>
        <option value="manual">when you say — a new release waits for you</option>
        <option value="pinned">never — it stays on this release</option>
      </select>
    ) : null
  const missing = given?.secrets.filter((x) => !x.held && !x.optional) ?? []
  // what an app's Details leaves out: said by the page itself, or the kernel's own bookkeeping
  const UNSAID = new Set([
    'app',
    'name',
    'target',
    'where',
    'door',
    'version',
    'upgrades',
    'why',
    'stage',
    'stageDone',
    'stageTotal',
    'health',
    'healthAt',
    'checkedAt',
    'changedAt',
  ])
  const fieldsBlock = detail ? (
    <>
      <dl className="mt-2 grid grid-cols-1 gap-x-8 gap-y-1.5 sm:grid-cols-2">
        {[...detail.fields.filter((f) => !guards.has(f.name) && !(appPage && UNSAID.has(f.name))), ...writableExtras].map((f) => {
          // an object field (a task's waitingOn {owner, action}) is
          // written by Silos for the owner, never typed here as text
          const writable = f.type === 'object' ? undefined : setFieldAction?.fields?.find((w) => w.name === f.name)
          // a field with no value is not drawn (a running
          // process has no exitedAt) — unless the owner may write
          // it here: then its row is where the value goes
          if (!writable && (f.value === null || f.value === undefined || f.value === '')) return null
          const path = f.type === 'attachment' && typeof f.value === 'string' ? attachmentPath(f.value) : null
          return (
            <div key={f.name} className="flex items-baseline gap-3 border-b border-line/50 py-1">
              <dt className="w-[16ch] shrink-0 break-all font-mono text-[11px] text-ink-3" title={'label' in f && f.label ? f.name : undefined}>
                {'label' in f && f.label ? f.label : f.name.split('.').pop()}
              </dt>
              <dd className="min-w-0 flex-1 text-[13px] text-ink">
                {switchable && f.name === 'upgrades' ? (
                  <select
                    aria-label="Set updates"
                    data-testid="instance-upgrades"
                    value={typeof f.value === 'string' ? f.value : 'manual'}
                    onChange={(e) =>
                      void act(async () =>
                        setVerbSaid({ words: (await api.silos.setUpgrades(siloId, { key: recordKey, upgrades: e.target.value })).says, failed: false }),
                      )
                    }
                    className="rounded border border-line bg-panel px-1 py-0.5 text-[12.5px]"
                  >
                    <option value="manual">manual — a new release waits for you</option>
                    <option value="auto">auto — Silos updates it, and goes back if it does not answer</option>
                    <option value="pinned">pinned — stays on this release</option>
                  </select>
                ) : writable && !writable.values ? (
                  <InlineEdit
                    field={f}
                    clearable={writable.clearable === true}
                    onSave={(value) =>
                      act(() => api.silos.setField(siloId, { key: recordKey, field: f.name, value, ...(detail.version ? { version: detail.version } : {}) }))
                    }
                  />
                ) : writable && writable.values ? (
                  <select
                    aria-label={`Set ${f.name}`}
                    value={typeof f.value === 'string' ? f.value : ''}
                    onChange={(e) =>
                      void act(() =>
                        api.silos.setField(siloId, {
                          key: recordKey,
                          field: f.name,
                          value: e.target.value,
                          ...(detail.version ? { version: detail.version } : {}),
                        }),
                      )
                    }
                    className="rounded border border-line bg-panel px-1 py-0.5 text-[12.5px]"
                  >
                    {writable.values.map((v) => (
                      <option key={v} value={v}>
                        {stateWord(states, v)}
                      </option>
                    ))}
                  </select>
                ) : path ? (
                  <button
                    type="button"
                    onClick={() => setViewerPath(path)}
                    className="break-all text-left underline-offset-2 hover:text-terracotta-strong hover:underline"
                  >
                    {f.text}
                  </button>
                ) : (
                  <span className="break-words">{f.text}</span>
                )}
                {overlay.some((o) => o.field === f.name && o.conflict === null) ? (
                  <span className="ml-2 font-mono text-[10px] text-ink-3" title="your value stands over the source's until it catches up">
                    your edit stands
                  </span>
                ) : null}
              </dd>
            </div>
          )
        })}
      </dl>
      {extraEntries.length > 0 && !appPage ? (
        <div className="mt-2">
          <button
            type="button"
            onClick={() => setExtraOpen((v) => !v)}
            className="font-mono text-[11px] text-ink-3 underline-offset-2 hover:text-ink hover:underline"
          >
            {extraEntries.length} field{extraEntries.length === 1 ? '' : 's'} preserved as written {extraOpen ? '— hide' : '— show'}
          </button>
          {extraOpen ? (
            <pre className="mt-1 overflow-x-auto rounded-lg border border-line bg-panel px-3 py-2 font-mono text-[11px] text-ink-2">
              {JSON.stringify(detail.extra, null, 2)}
            </pre>
          ) : null}
        </div>
      ) : null}
    </>
  ) : null
  const messageBlock =
    detail && messageAction?.templates && messageAction.templates.length > 0 ? (
      <>
        <ul className="mt-2 flex flex-col gap-1.5">
          {messageAction.templates.map((t, i) => (
            <li key={t}>
              {templateIdx === i ? (
                <div className="rounded-lg border border-line bg-panel px-3 py-2">
                  <p className="text-[13px] text-ink" data-testid="silo-template-preview">
                    {fillTemplate(t, detail)}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    <Act
                      primary
                      onClick={() => {
                        setTemplateIdx(null)
                        void send(i)
                      }}
                    >
                      Send
                    </Act>
                    {producer ? (
                      <Act
                        onClick={() => {
                          if (making) return
                          setTemplateIdx(null)
                          void makeTask(i)
                        }}
                      >{`Make it a task for ${producer.name} ›`}</Act>
                    ) : null}
                    <Act onClick={() => setTemplateIdx(null)}>Cancel</Act>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setTemplateIdx(i)
                    setSentNote(null)
                  }}
                  className="text-left text-[12.5px] text-ink-2 underline-offset-2 hover:text-terracotta-strong hover:underline"
                >
                  {fillTemplate(t, detail)}
                </button>
              )}
            </li>
          ))}
        </ul>
        {sentNote ? (
          <p role="status" className="mt-2 text-[12px] text-ink-2" data-testid="silo-sent-note">
            {sentNote}
          </p>
        ) : null}
      </>
    ) : null
  const childrenBlock = detail ? (
    <>
      {detail.children
        .filter((c) => c.rows.length > 0 || c.append)
        .map((c) => (
          <section key={c.collection} className="mt-7">
            <SectionLabel>{c.collection}</SectionLabel>
            <ul className="mt-2 flex flex-col">
              {c.rows.map((k) => (
                <li key={k.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line/50 py-1.5">
                  <span className="min-w-0 flex-1 text-[13px] text-ink">
                    {k.by ? <span className="mr-1.5 font-mono text-[11px] text-ink-3">{k.by} —</span> : null}
                    {k.url ? (
                      <a href={k.url} target="_blank" rel="noreferrer" className="underline-offset-2 hover:text-terracotta-strong hover:underline">
                        {k.identity || k.id}
                      </a>
                    ) : (
                      k.identity || k.id
                    )}
                  </span>
                  <span className="shrink-0 font-mono text-[11.5px] text-ink-2">
                    {k.stateLabel}
                    {k.at ? `${k.stateLabel ? ' · ' : ''}${momentWord(k.at)}` : ''}
                  </span>
                  {c.move && c.move.targets.length > 0 ? (
                    <select
                      aria-label={`Move ${k.identity || k.id} to`}
                      value=""
                      onChange={(e) => {
                        const to = e.target.value
                        if (to) void act(() => api.silos.move(siloId, `${recordKey}/${c.collection}/${k.id}`, to, detail.version ?? undefined))
                      }}
                      className="shrink-0 rounded border border-line bg-panel px-1 py-0.5 text-[12px] text-ink-2"
                    >
                      <option value="">move to…</option>
                      {c.move.targets.map((t) => (
                        <option key={t.key} value={t.key}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  ) : null}
                </li>
              ))}
            </ul>
            {c.append ? (
              <AppendForm
                collection={c.collection}
                fields={c.append.fields}
                {...(c.collection === 'notes' && reopensOnNote ? { says: `Write to ${reopensOnNote} — reopens it` } : {})}
                onAdd={async (values) => {
                  try {
                    await api.silos.append(siloId, { key: recordKey, collection: c.collection, values, ...(detail.version ? { version: detail.version } : {}) })
                    setNotice(null)
                    await load()
                    return true
                  } catch (e) {
                    setNotice(
                      e instanceof ApiError && e.status === 409
                        ? 'Someone wrote this record first — re-read; your note was not added. Try again.'
                        : e instanceof Error
                          ? e.message
                          : String(e),
                    )
                    await load()
                    return false
                  }
                }}
              />
            ) : null}
          </section>
        ))}
    </>
  ) : null
  const storyBlock = detail ? (
    <>
      {story.length === 0 ? (
        <p className="mt-2 font-mono text-[11px] text-ink-3">nothing observed yet</p>
      ) : (
        <ul className="mt-2 flex flex-col">
          {story.map((l, i) => (
            <li key={`${l.at}-${i}`} className="flex items-baseline gap-3 border-b border-line/50 py-1.5">
              <span className="w-[18ch] shrink-0 font-mono text-[11px] text-ink-3">{momentWord(l.at)}</span>
              <span className={`min-w-0 flex-1 text-[13px] ${l.source === 'event' ? 'text-ink' : 'text-ink-2'}`}>{l.text}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  ) : null
  const fileLine = detail?.record.file ? (
    <p className="mt-7 font-mono text-[10.5px] text-ink-3">
      <button type="button" onClick={() => setViewerPath(detail.record.file)} className="break-all text-left underline-offset-2 hover:text-ink hover:underline">
        {detail.record.file}
      </button>
    </p>
  ) : null

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <PageHeader
        testId="silo-record-header"
        crumbs={
          appPage
            ? [{ label: 'Home', onClick: () => changePage(null) }]
            : [silosCrumb(changePage), siloCrumb(changePage, siloId, detail?.silo.name ?? siloLabel, backView)]
        }
        seal={<SiloSeal silo={descriptor} />}
        // a record's identity is often a phrase: two lines, never cut short
        wrapTitle
        // an empty identity: the project's list's words, else «(untitled)»
        // an app is called by its name: where it runs is a fact under it
        title={detail ? (appName ?? identityWords(detail.record)) : <span className="text-ink-3">Reading…</span>}
        // its state, when, its anchors (each a door to its hub), the remarks
        facts={
          detail && appPage ? (
            <Fact className="gap-4 whitespace-normal">
              <span className="flex items-center gap-1.5 text-ink">
                <span aria-hidden="true" className={`h-[7px] w-[7px] rounded-full ${STATE_DOT[appState ?? ''] ?? 'bg-ink/25'}`} />
                {appState === 'upgrading' ? 'updating' : detail.record.stateLabel}
              </span>
              {valueOf('version') ? <span>version {valueOf('version')}</span> : null}
              {valueOf('where') ? <span>on {valueOf('where')}</span> : null}
            </Fact>
          ) : detail ? (
            <>
              <Fact className="text-ink">{detail.record.stateLabel}</Fact>
              {detail.record.at ? <Fact>{momentWord(detail.record.at)}</Fact> : null}
              {anchors.map((a) => (
                <Fact key={`${a.hub}:${a.value}`} truncate>
                  <button
                    type="button"
                    onClick={() => openAnchor(a.hub, a.value)}
                    className="min-w-0 truncate underline-offset-2 hover:text-terracotta-strong hover:underline"
                  >
                    {a.hub === 'agent'
                      ? `with ${agentWord(agents, a.value)}`
                      : a.hub === 'folder'
                        ? `in ${a.value.split('/').filter(Boolean).pop()}`
                        : a.hub === 'task'
                          ? `for ${taskRefOf(a.value, taskReading.tasks)}`
                          : a.value}
                  </button>
                </Fact>
              ))}
              {detail.record.remarks.map((m) => (
                <Fact key={m} truncate className="text-ink-3">
                  <span className="min-w-0 truncate">{m}</span>
                </Fact>
              ))}
            </>
          ) : null
        }
        // a record with a dedicated surface names its house — this generic
        // page stays whole (machinery view), but the gesture lives there
        // (the owner answered a task from BOTH
        // boxes without knowing they were the same)
        actions={
          headerVerbs.length > 0 ? (
            <>{headerVerbs.map((a) => verbButton(a, appPage && (a.name === 'open-instance' || a.name === 'start-instance')))}</>
          ) : undefined
        }
        notes={(() => {
          const house = detail && siloId === PLANS_SILO ? taskPageOfKey(recordKey) : null
          return house ? (
            <p className="mt-0.5 truncate text-[12.5px]">
              <button
                type="button"
                data-testid="record-house-door"
                onClick={() => changePage(house)}
                className="text-terracotta-strong underline decoration-terracotta/40 underline-offset-2 hover:decoration-terracotta"
              >
                This task’s house ›
              </button>
              <span className="text-ink-3"> — its conversations, wakes and the answer box live there.</span>
            </p>
          ) : null
        })()}
      />
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-[56rem] px-4 pb-12 pt-1 sm:px-5">
          {error ? (
            <div role="alert" className="mt-4 text-[13px] text-terracotta-strong">
              {error}
            </div>
          ) : null}
          {notice ? (
            <div role="status" className="mt-4 rounded-lg border border-terracotta/40 bg-terracotta-soft px-3 py-2 text-[12.5px] text-ink">
              {notice}
            </div>
          ) : null}
          {verbSaid ? (
            <p role="status" data-testid="silo-verb-said" className={`mt-4 text-[13px] ${verbSaid.failed ? 'text-terracotta-strong' : 'text-ink-2'}`}>
              {verbSaid.words}
            </p>
          ) : null}

          {given && !appPage ? (
            <div className="max-w-[34rem]">
              <AppUpdate a={given} />
            </div>
          ) : null}

          {detail && appPage ? (
            <>
              {busyState ? (
                <ol className="mt-5 max-w-[34rem]" data-testid="app-progress">
                  <StartStages key={recordKey} name={appName ?? 'it'} at={progressOf(detail)} {...(Number.isFinite(changedAt) ? { since: changedAt } : {})} />
                </ol>
              ) : appState === 'retired' ? (
                <p data-testid="app-why" className="mt-5 max-w-[62ch] text-pretty text-[14px] leading-relaxed text-ink">
                  {appName} is retired: it is not on Home or in the rail.{' '}
                  {given?.dataKept
                    ? 'Its data is still on this machine, and adding it again uses it.'
                    : 'None of its data is left: adding it again starts fresh.'}
                </p>
              ) : valueOf('why') ? (
                <Failure why={valueOf('why')!} testId="app-why" className="mt-5 max-w-[62ch] text-[14px] leading-relaxed text-ink" />
              ) : null}
              {missing.length > 0 ? (
                <div className="mt-4 flex max-w-[34rem] flex-col gap-2 rounded-lg bg-terracotta-soft px-3 py-2.5" data-testid="app-secrets">
                  <p className="text-[13.5px] text-ink">
                    {appName} needs {missing.length === 1 ? 'a secret' : 'secrets'} the Vault does not hold.
                  </p>
                  {missing.map((x) => (
                    <SecretField key={x.name} name={x.name} onAdded={() => useStore.setState((s) => ({ siloTick: s.siloTick + 1 }))} />
                  ))}
                </div>
              ) : null}
              {given ? (
                <div className="max-w-[34rem]">
                  <AppUpdate a={given} />
                </div>
              ) : null}
              {upgradeVerb ? (
                <div className="mt-3 flex max-w-[34rem] flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg bg-terracotta-soft px-3 py-2.5">
                  <p className="text-[13.5px] text-ink">
                    {appName} {valueOf('availableVersion') ?? 'a newer release'} is out.
                  </p>
                  {verbButton(upgradeVerb)}
                </div>
              ) : null}
              {asksBlock}
              <div className="mt-6 divide-y divide-line border-y border-line">
                {enginesBlock ? (
                  <AppSection title="Runs on" testId="instance-engines">
                    {enginesBlock}
                  </AppSection>
                ) : null}
                {machinesBlock ? (
                  <AppSection title="Works on" testId="instance-machines">
                    {machinesBlock}
                  </AppSection>
                ) : null}
                {(reachBlock || deviceBlock) && appState !== 'retired' ? (
                  <AppSection title="Reached by" testId="instance-reach">
                    {reachBlock}
                    {deviceBlock}
                  </AppSection>
                ) : null}
                {updatesBlock && appState !== 'retired' ? (
                  <AppSection title="Updates" testId="instance-updates">
                    {updatesBlock}
                  </AppSection>
                ) : null}
                {elsewhereBlock ? (
                  <AppSection title="Elsewhere" testId="instance-offers">
                    {elsewhereBlock}
                  </AppSection>
                ) : null}
                <details data-testid="app-details" className="group py-4">
                  <summary className="flex cursor-pointer list-none items-center gap-2 rounded-sm font-display text-[18px] text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-terracotta [&::-webkit-details-marker]:hidden">
                    <ChevronRight size={16} aria-hidden="true" className="text-ink-3 group-open:rotate-90" />
                    Details
                  </summary>
                  {fieldsBlock}
                  {rollbackVerb ? <div className="mt-4 flex">{verbButton(rollbackVerb)}</div> : null}
                  {messageBlock}
                  {childrenBlock}
                  <h3 className="mt-6 text-[13px] font-medium text-ink">What happened</h3>
                  {storyBlock}
                  {fileLine}
                </details>
              </div>
              {retireVerb ? (
                <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-2" data-testid="app-retire">
                  {verbButton(retireVerb)}
                  <p className="text-[12.5px] text-ink-3">
                    Stops {appName} on {valueOf('where') ?? 'this machine'} and takes it off Home and the rail. Its data stays, and you can add it again.
                  </p>
                </div>
              ) : null}
            </>
          ) : null}

          {detail && !appPage ? (
            <>
              {asksBlock}

              {enginesBlock ? (
                <section className="mt-7" data-testid="instance-engines">
                  <SectionLabel>Runs on</SectionLabel>
                  <div className="mt-2">{enginesBlock}</div>
                </section>
              ) : null}

              {machinesBlock ? (
                <section className="mt-7" data-testid="instance-machines">
                  <SectionLabel>Works on</SectionLabel>
                  <div className="mt-2">{machinesBlock}</div>
                </section>
              ) : null}

              {reachBlock ? (
                <section className="mt-7" data-testid="instance-reach">
                  <SectionLabel>Reached by</SectionLabel>
                  <div className="mt-2">{reachBlock}</div>
                </section>
              ) : null}

              {elsewhereBlock ? (
                <section className="mt-7" data-testid="instance-offers">
                  <SectionLabel>Elsewhere</SectionLabel>
                  <div className="mt-2">{elsewhereBlock}</div>
                </section>
              ) : null}

              {/* the fields, in the kind's own vocabulary */}
              <section className="mt-7">
                <SectionLabel>Fields</SectionLabel>
                {fieldsBlock}
              </section>

              {messageBlock ? (
                <section className="mt-7">
                  <SectionLabel>Message the producer</SectionLabel>
                  {messageBlock}
                </section>
              ) : null}

              {childrenBlock}

              <section className="mt-7">
                <SectionLabel>Story</SectionLabel>
                {storyBlock}
              </section>

              {fileLine}
            </>
          ) : null}
        </div>
      </div>
      {viewerPath ? <FileViewer path={viewerPath} onClose={() => setViewerPath(null)} /> : null}
    </div>
  )
}

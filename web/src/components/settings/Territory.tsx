// settings/Territory.tsx — Settings › Territory: the fence's three surfaces on one page — the files an agent can
// touch, the secrets it can use, the hosts it can call.
//
// Each thing said once (Panel, not detail):
// - the roster first: one row per agent, a fence post per surface (filled =
//   held, half = partly, hollow = open). The files toggle sits in its row; a
//   row opens to the agent's three surfaces — its fence's places, its
//   secrets by mode with the signed calls folded, its egress mode, allowlist
//   and the proxy's refusals folded.
// - then the surfaces: what holds each one and what doesn't — the same for
//   every agent, so said once, under the roster. Secrets and Network are
//   joined by a bracket: together they make the agent work with a service
//   it cannot call.
// - the private paths (every fenced agent's files) close the section.
//
// The signing and network words are binding UI text: SIGNING_* (VaultSigning)
// and NETWORK_* below.
import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronRight, KeyRound, Plus, Signature, X } from 'lucide-react'
import { useStore } from '../../store'
import { api } from '../../lib/api'
import { MASTER_ID } from '../../lib/constants'
import { descriptorIn, useHarnessDescriptors } from '../../lib/harnesses'
import { relTimeOf } from '../../lib/rel-time'
import { refusedToday, secretsOf, servedNotCallable, type Hold, type SecretsReading } from '../../lib/territory-view'
import type { AgentEgress, AgentView, EgressRejection, FenceRefusedAgent, FenceScope, TerritoryAgent, VaultEntry } from '../../lib/types'
import { basename } from '../../lib/routes'
import { FenceScopeLines } from '../FenceScope'
import { MODE_DELIVERED, MODE_SIGNED, SIGNING_DOESNT, SIGNING_HOLDS, SignedCallsFold } from '../VaultSigning'
import { QUIET_BTN, Section, SettingRow } from './primitives'
import { setProjectsFolder, useProjectsFolder } from '../../lib/projects-folder'
import { agentNameIn } from '../../lib/agent-name'

// ---- the surfaces, said once ------------------------------------------

const FILES_HOLDS = [
  "Every agent with a folder, its territory on or off: its file tools and a plain shell read (a cat) stay out of other projects' folders, their conversations and memory, and the credentials Silos keeps.",
  "Territory on: also out of Silos' other data, Claude login & settings, other agents' state and your private paths — unless it works inside one.",
  "Territory on: its shell can't drive Silos' consoles (tmux), and no process's command line or environment is readable — reductions, not walls.",
]
const FILES_DOESNT = [
  'A script or interpreter it runs in a shell — that runs as you and reaches what you reach.',
  "A folder that holds what every agent needs — Silos itself, its data, the temp dir (say, your home) — stays open; the agent's row says which, and why.",
  'A console keeps the fence it started with until it is reopened.',
]
const SECRETS_DOESNT_EXTRA = 'An entry in its environment: that value is in its hands.'
export const NETWORK_HOLDS = [
  'The slip-ups and casual exfiltration — curl, npm, any tool that honours the proxy env (nearly all do).',
  'TLS tunnels pass intact — Silos never inspects them.',
]
export const NETWORK_DOESNT = [
  'A determined agent can drop the env or open a raw socket.',
  "git over SSH doesn't cross an HTTP proxy.",
  "Node's own fetch (undici) ignores HTTP_PROXY by default.",
  'This is a fence, not a box — Silos does not sandbox the agent’s process.',
]
export const TOGETHER = 'A signed entry + an allowlist = the agent works with a service it cannot call — the call leaves the server.'

function Lines({ items, tone }: { items: readonly string[]; tone: 'holds' | 'doesnt' }) {
  return (
    <ul className={`space-y-1 ${tone === 'holds' ? 'text-ink' : 'text-ink-2'}`}>
      {items.map((t) => (
        <li key={t}>{t}</li>
      ))}
    </ul>
  )
}

// one surface's row: its name and mechanism, then the two columns. On a
// phone the columns stack and each says its own heading.
function SurfaceRow({ name, how, holds, doesnt, note }: { name: string; how: string; holds: readonly string[]; doesnt: readonly string[]; note?: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-x-5 gap-y-2 py-3.5 sm:grid-cols-[6.5rem_minmax(0,1fr)_minmax(0,1fr)]" data-testid={`surface-${name.toLowerCase()}`}>
      <div>
        <div className="text-[13px] font-medium text-ink">{name}</div>
        <div className="mt-0.5 text-[11px] leading-snug text-ink-3">{how}</div>
      </div>
      <div>
        <div className="mb-1 text-[11px] text-ink-3 sm:hidden">What holds it</div>
        <Lines items={holds} tone="holds" />
      </div>
      <div>
        <div className="mb-1 text-[11px] text-ink-3 sm:hidden">What doesn't hold it</div>
        <Lines items={doesnt} tone="doesnt" />
        {note}
      </div>
    </div>
  )
}

function Surfaces({ engineNotes }: { engineNotes: string[] }) {
  return (
    <div className="text-[12px] leading-relaxed" data-testid="territory-surfaces">
      <div className="hidden grid-cols-[6.5rem_minmax(0,1fr)_minmax(0,1fr)] gap-x-5 pb-1.5 text-[11px] text-ink-3 sm:grid">
        <span />
        <span>What holds it</span>
        <span>What doesn't hold it</span>
      </div>
      <div className="border-t border-line">
        <SurfaceRow
          name="Files"
          how="its engine's permission rules, generated by Silos"
          holds={FILES_HOLDS}
          doesnt={FILES_DOESNT}
          note={engineNotes.map((n) => (
            <p key={n} className="mt-1 text-ink-2">
              {n}
            </p>
          ))}
        />
      </div>
      {/* the bracket: these two surfaces close on each other */}
      <div className="relative border-t border-line">
        <span
          aria-hidden="true"
          className="absolute bottom-3 left-[-14px] top-3.5 w-[7px] rounded-l-[3px] border-y-2 border-l-2 border-terracotta/70 max-sm:left-[-10px]"
        />
        <SurfaceRow name="Secrets" how="the Vault signs the call for it" holds={SIGNING_HOLDS} doesnt={[...SIGNING_DOESNT, SECRETS_DOESNT_EXTRA]} />
        <div className="border-t border-line">
          <SurfaceRow name="Network" how="a local proxy in its environment lets through only its allowlist" holds={NETWORK_HOLDS} doesnt={NETWORK_DOESNT} />
        </div>
        <p className="pb-3.5 text-[12.5px] leading-snug text-ink sm:pl-[calc(6.5rem+1.25rem)]" data-testid="territory-together">
          <span className="text-terracotta-strong">Together:</span> {TOGETHER}
        </p>
      </div>
    </div>
  )
}

// ---- the roster -------------------------------------------------------

/** How much of a surface is held, as one mark down the three columns: a full
 *  dot = held, half = partly, a ring = open; nothing to hold draws nothing
 *  (its words say so). The words beside it carry the fact — the mark only
 *  lets the eye run down a column. */
function HoldMark({ hold }: { hold: Hold }) {
  const base = 'inline-block h-[7px] w-[7px] shrink-0 rounded-full'
  if (hold === 'held') return <span aria-hidden="true" className={`${base} bg-ink`} />
  if (hold === 'partial')
    return (
      <span aria-hidden="true" className={`${base} border border-ink`} style={{ background: 'linear-gradient(to right, var(--ink) 50%, transparent 50%)' }} />
    )
  if (hold === 'open') return <span aria-hidden="true" className={`${base} border border-ink-3`} />
  return <span aria-hidden="true" className="inline-block w-[7px] shrink-0 max-sm:hidden" />
}

/** The one control of the roster — fence this agent's files — drawn as what
 *  it is, a switch: dark when it holds, like the full dot of its neighbours. */
function FenceSwitch({ id, name, on, onToggle }: { id: string; name: string; on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      id={`fenced-${id}`}
      aria-checked={on}
      aria-label={`Territory: ${name}`}
      onClick={onToggle}
      className="group/fence flex items-center gap-2 rounded-sm max-sm:-mx-2 max-sm:-my-[9px] max-sm:px-2 max-sm:py-[9px]"
    >
      <span
        aria-hidden="true"
        className={`relative inline-block h-[14px] w-[24px] shrink-0 rounded-full border transition-colors duration-150 ${on ? 'border-ink bg-ink' : 'border-ink-3 bg-transparent group-hover/fence:border-ink-2'}`}
      >
        <span
          className={`absolute top-[2px] h-[8px] w-[8px] rounded-full transition-[left,background-color] duration-150 ${on ? 'left-[12px] bg-canvas' : 'left-[2px] bg-ink-3 group-hover/fence:bg-ink-2'}`}
        />
      </span>
      <span data-testid={`fenced-${id}`} className={`max-sm:sr-only ${on ? 'text-ink' : 'text-ink-2'}`}>
        {on ? 'fenced' : 'open'}
      </span>
    </button>
  )
}

// the column heads are said once, above the roster (on a phone too). On a
// phone a cell is its mark alone, centred under its head: the words stay for
// assistive tech (WORDS), the opened row says them in full.
function Cell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-1.5 text-[12px] max-sm:justify-center" data-surface={label}>
      {children}
    </div>
  )
}
const WORDS = 'max-sm:sr-only'
// nothing to mark (no folder, no secrets): a faint dash on a phone, where no
// word stands beside it
const PhoneDash = () => (
  <span aria-hidden="true" className="text-[12px] text-ink-3/70 sm:hidden">
    –
  </span>
)

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

function secretsWords(s: SecretsReading): string {
  if (s.hold === 'none') return 'none'
  const parts = [s.signed.length > 0 ? `${s.signed.length} signed` : null, s.delivered.length > 0 ? `${s.delivered.length} in env` : null]
  return parts.filter(Boolean).join(', ')
}

// ---- one agent, opened --------------------------------------------------

function Band({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-x-5 gap-y-1.5 border-t border-line/70 py-3 first:border-t-0 sm:grid-cols-[6.5rem_minmax(0,1fr)]">
      <div className="text-[12px] text-ink-3">{name}</div>
      <div className="min-w-0 text-[12px] leading-relaxed text-ink-2">{children}</div>
    </div>
  )
}

function SecretsBand({ agent, secrets, nameOf }: { agent: AgentView; secrets: SecretsReading; nameOf: (id: string | null) => string }) {
  const changePage = useStore((s) => s.changePage)
  return (
    <div className="space-y-1.5" data-testid={`secrets-${agent.id}`}>
      {secrets.hold === 'none' ? <p>No Vault secret reaches {agent.name}.</p> : null}
      {secrets.signed.length > 0 ? (
        <div className="flex items-start gap-1.5">
          <Signature size={12} aria-hidden="true" className="mt-[3px] shrink-0 text-ink" />
          <div className="min-w-0">
            <span className="text-ink">{MODE_SIGNED}</span>
            <span className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
              {secrets.signed.map((s) => (
                <span key={s.name} className="font-mono text-[11px] text-ink">
                  {s.name}
                  {s.host ? <span className="text-ink-3"> for {s.host}</span> : null}
                </span>
              ))}
            </span>
          </div>
        </div>
      ) : null}
      {secrets.delivered.length > 0 ? (
        <div className="flex items-start gap-1.5">
          <KeyRound size={11} aria-hidden="true" className="mt-[3px] shrink-0 text-ink-2" />
          <div className="min-w-0">
            <span>{MODE_DELIVERED}</span>
            <span className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
              {secrets.delivered.map((n) => (
                <span key={n} className="font-mono text-[11px] text-ink-2">
                  {n}
                </span>
              ))}
            </span>
          </div>
        </div>
      ) : null}
      {secrets.signed.length > 0 ? <SignedCallsFold filter={{ agent: agent.id }} showEntry nameOf={nameOf} /> : null}
      <button type="button" onClick={() => changePage({ kind: 'vault' })} className="text-[12px] font-medium text-terracotta-strong hover:underline">
        {secrets.delivered.length > 0 ? 'Sign one in the Vault ›' : 'Vault ›'}
      </button>
    </div>
  )
}

/** The proxy's refusals for one agent, folded like the signed calls. */
function RefusalsFold({ agentId, refreshKey }: { agentId: string; refreshKey: unknown }) {
  const [rows, setRows] = useState<EgressRejection[] | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let cancelled = false
    Promise.resolve(api.territory.egressRejections({ agent: agentId, limit: 20 }))
      .then((r) => {
        if (!cancelled) setRows(r ?? [])
      })
      .catch(() => {
        if (!cancelled) setRows([])
      })
    return () => {
      cancelled = true
    }
  }, [agentId, refreshKey])
  if (rows === null) return null
  if (rows.length === 0)
    return (
      <p className="text-[11px] text-ink-3" data-testid="egress-refusals">
        No refused calls yet — each one will show here.
      </p>
    )
  const last = rows[0]!
  const summary = `${rows.length === 20 ? 'Last 20' : rows.length} refused · last ${relTimeOf(last.at) ?? ''} — ${last.host}`
  return (
    <div data-testid="egress-refusals">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-w-0 items-center gap-1 text-left text-[11px] text-[var(--health-amber)] hover:text-ink"
      >
        <ChevronRight size={12} aria-hidden="true" className={`shrink-0 transition-transform duration-150 ${open ? 'rotate-90' : ''}`} />
        <span className="truncate">{summary}</span>
      </button>
      {open ? (
        <ul className="mt-1.5 divide-y divide-line/50 font-mono text-[10.5px]">
          {rows.map((r, i) => (
            <li
              key={`${r.at}-${i}`}
              className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_3.6rem] items-baseline gap-x-2 py-1 max-sm:grid-cols-[minmax(0,1fr)_3.6rem] max-sm:gap-y-0.5"
            >
              <span className="truncate text-ink" title={`${r.host}:${r.port}`}>
                {r.host}
                {r.port !== 443 ? <span className="text-ink-3">:{r.port}</span> : null}
              </span>
              <span className="truncate font-sans text-[11px] text-ink-2 max-sm:order-3 max-sm:col-span-2" title={r.reason}>
                {r.reason}
              </span>
              <span className="whitespace-nowrap text-right text-ink-3">{relTimeOf(r.at)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

function NetworkBand({
  agent,
  egress,
  engineLabel,
  secrets,
  onChange,
}: {
  agent: AgentView
  egress: AgentEgress
  engineLabel: string
  secrets: SecretsReading
  onChange: (next: AgentEgress) => void
}) {
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [engineOpen, setEngineOpen] = useState(false)
  const allow = egress.mode === 'allowlist'
  const pinned = (egress.engine?.hosts ?? []).filter((h) => !h.optional)
  const offered = (egress.engine?.hosts ?? []).filter((h) => h.optional && !egress.hosts.includes(h.host))
  const served = servedNotCallable(secrets, egress)

  async function save(change: { mode?: AgentEgress['mode']; hosts?: string[] }): Promise<boolean> {
    setBusy(true)
    try {
      onChange(await api.territory.setEgress(agent.id, change))
      setRefusal(null)
      return true
    } catch (e) {
      setRefusal(e instanceof Error ? e.message : String(e))
      return false
    } finally {
      setBusy(false)
    }
  }
  async function add(): Promise<void> {
    const hosts = draft
      .split(/[\s,]+/)
      .map((h) => h.trim())
      .filter(Boolean)
    if (hosts.length === 0 || busy) return
    if (await save({ hosts: [...egress.hosts, ...hosts] })) setDraft('')
  }

  const seg = (on: boolean): string => `px-2.5 py-1 text-[11.5px] transition-colors duration-150 ${on ? 'bg-ink text-canvas' : 'text-ink-2 hover:text-ink'}`
  return (
    <div className="space-y-2" data-testid={`network-${agent.id}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div role="radiogroup" aria-label={`Network: ${agent.name}`} className="inline-flex overflow-hidden rounded-md border border-line">
          <button
            type="button"
            role="radio"
            aria-checked={!allow}
            disabled={busy}
            onClick={() => {
              if (allow) void save({ mode: 'open' })
            }}
            className={seg(!allow)}
          >
            Open
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={allow}
            disabled={busy}
            onClick={() => {
              if (!allow) void save({ mode: 'allowlist' })
            }}
            className={`border-l border-line ${seg(allow)}`}
          >
            Allowlist
          </button>
        </div>
        <span>{allow ? `only the hosts below, plus ${engineLabel}'s own` : 'it can call any host'}</span>
      </div>
      {allow ? (
        <>
          <ul className="flex flex-wrap gap-1.5" aria-label={`${agent.name}'s allowlist`}>
            {egress.hosts.map((h) => (
              <li key={h} className="inline-flex items-center gap-1 rounded-md border border-line bg-panel py-0.5 pl-2 pr-1 font-mono text-[11px] text-ink">
                {h}
                <button
                  type="button"
                  aria-label={`Remove ${h}`}
                  disabled={busy}
                  onClick={() => void save({ hosts: egress.hosts.filter((x) => x !== h) })}
                  className="rounded p-0.5 text-ink-3 hover:text-terracotta"
                >
                  <X size={11} aria-hidden="true" />
                </button>
              </li>
            ))}
            <li className="inline-flex">
              <form
                className="inline-flex"
                onSubmit={(ev) => {
                  ev.preventDefault()
                  void add()
                }}
              >
                <input
                  aria-label={`Add a host for ${agent.name}`}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={egress.hosts.length === 0 ? 'api.example.com or *.example.com' : 'add a host'}
                  spellCheck={false}
                  className="w-52 max-w-full rounded-l-md border border-line bg-canvas px-2 py-0.5 font-mono text-[11px] text-ink outline-none focus:border-terracotta"
                />
                <button
                  type="submit"
                  disabled={busy || draft.trim() === ''}
                  className="rounded-r-md border border-l-0 border-line px-2 text-[11px] text-ink-2 hover:text-ink disabled:opacity-40"
                >
                  Add
                </button>
              </form>
            </li>
          </ul>
          {refusal ? (
            <p role="alert" className="text-[11px] leading-snug text-terracotta-strong">
              {refusal}
            </p>
          ) : null}
          {egress.engine ? (
            <div>
              <button
                type="button"
                aria-expanded={engineOpen}
                onClick={() => setEngineOpen((v) => !v)}
                className="flex items-center gap-1 text-[11px] text-ink-2 hover:text-ink"
              >
                <ChevronRight size={12} aria-hidden="true" className={`shrink-0 transition-transform duration-150 ${engineOpen ? 'rotate-90' : ''}`} />
                {engineLabel}'s own: {plural(pinned.length, 'host')}, always let through
              </button>
              {engineOpen ? (
                <div className="mt-1.5 pl-4">
                  <ul className="grid grid-cols-1 gap-x-4 gap-y-0.5 sm:grid-cols-2">
                    {pinned.map((h) => (
                      <li key={h.host} className="min-w-0 truncate text-[11px]" title={h.reason}>
                        <span className="font-mono text-ink">{h.host}</span> <span className="text-ink-3">{h.reason}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1 text-[10.5px] text-ink-3">
                    From{' '}
                    <a href={egress.engine.source} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">
                      {egress.engine.source.replace(/^https?:\/\//, '')}
                    </a>
                  </p>
                </div>
              ) : null}
              {offered.length > 0 ? (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-4">
                  <span className="text-[11px] text-ink-3">Optional for {engineLabel}:</span>
                  {offered.map((h) => (
                    <button
                      key={h.host}
                      type="button"
                      disabled={busy}
                      title={h.reason}
                      aria-label={`Allow ${h.host} (${h.reason})`}
                      onClick={() => void save({ hosts: [...egress.hosts, h.host] })}
                      className="inline-flex items-center gap-0.5 rounded-md border border-dashed border-line px-1.5 py-0.5 font-mono text-[10.5px] text-ink-2 hover:border-ink-2 hover:text-ink"
                    >
                      <Plus size={10} aria-hidden="true" />
                      {h.host}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-[11px] text-ink-3">Its engine documents no hosts of its own — only the ones above get through.</p>
          )}
          {served.length > 0 ? (
            <p className="text-[12px] text-ink" data-testid={`together-${agent.id}`}>
              It works with{' '}
              {served.map((s, i) => (
                <span key={s.name}>
                  {i > 0 ? (i === served.length - 1 ? ' and ' : ', ') : ''}
                  <span className="font-mono text-[11px]">{s.host}</span>
                </span>
              ))}{' '}
              through its signed {served.length === 1 ? 'entry' : 'entries'} without being able to call {served.length === 1 ? 'it' : 'them'} — the call leaves
              the server.
            </p>
          ) : null}
          <p className="text-[11px] text-ink-3">A running console picks a change up when it restarts.</p>
        </>
      ) : refusal ? (
        <p role="alert" className="text-[11px] leading-snug text-terracotta-strong">
          {refusal}
        </p>
      ) : null}
      <RefusalsFold agentId={agent.id} refreshKey={egress.mode} />
    </div>
  )
}

// ---- the Projects folder ----------------------------------------------

// Where the next new project is born (server: projectsDir, checkProjectsDir).
// One row: the path, Change, and the sentence that nothing moves. Welcome
// and the New agent form reach it from the path they show.
export const PROJECTS_FOLDER_MOVES_NOTHING = 'Changing it moves nothing: every project stays where it is.'

function ProjectsFolderRow() {
  const folder = useProjectsFolder()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function choose(path: string | null): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      setProjectsFolder(await api.platformSettings.setProjectsDir(path))
      setEditing(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mb-8" data-testid="projects-folder">
      <SettingRow label="Projects folder" hint={<>Where the next new project is born, as a folder inside it. {PROJECTS_FOLDER_MOVES_NOTHING}</>}>
        {editing ? null : (
          <>
            <span className="font-mono text-xs text-ink">{folder.shown}</span>
            <button
              type="button"
              className={QUIET_BTN}
              onClick={() => {
                setDraft(folder.path ?? '')
                setError(null)
                setEditing(true)
              }}
            >
              Change
            </button>
          </>
        )}
      </SettingRow>
      {editing ? (
        <form
          className="mt-1"
          onSubmit={(e) => {
            e.preventDefault()
            void choose(draft.trim())
          }}
        >
          <label htmlFor="projects-folder-path" className="sr-only">
            The Projects folder’s absolute path
          </label>
          <input
            id="projects-folder-path"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            autoFocus
            spellCheck={false}
            placeholder="/home/user/Projects"
            className="w-full rounded-md border border-line bg-panel px-2.5 py-1.5 font-mono text-xs text-ink outline-none focus:border-ink-2"
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="submit" className={QUIET_BTN} disabled={busy || draft.trim() === ''}>
              {busy ? 'Saving…' : 'Save'}
            </button>
            <button type="button" className={QUIET_BTN} disabled={busy} onClick={() => setEditing(false)}>
              Cancel
            </button>
            {folder.chosen ? (
              <button type="button" className={QUIET_BTN} disabled={busy} onClick={() => void choose(null)}>
                Back to ~/Silos
              </button>
            ) : null}
            <span className="text-[11px] text-ink-3">A folder already on this machine; it may hold projects, never sit inside one.</span>
          </div>
        </form>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 font-mono text-[11px] text-terracotta-strong">
          {error}
        </p>
      ) : null}
    </div>
  )
}

// ---- the section --------------------------------------------------------

// The fence is rolled out one agent at a time (each one
// confirmed by the owner): `enabled` lists the agents whose files are fenced. A server
// with no territory route says so in one line (the tab is its only house).
export function TerritorySection() {
  const agents = useStore((s) => s.agents)
  const [saved, setSaved] = useState<string[] | null | undefined>(undefined)
  const [draft, setDraft] = useState('')
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [error, setError] = useState<string | null>(null)
  // null until the server has said the gate: no toggles yet.
  const [enabled, setEnabled] = useState<string[] | null>(null)
  const [gateError, setGateError] = useState<string | null>(null)
  // per agent: its harness and what the fence covers there (server facts)
  const [fenceFacts, setFenceFacts] = useState<Map<string, TerritoryAgent>>(new Map())
  // the other two surfaces: null = not (yet) known — the cell stays quiet
  const [vault, setVault] = useState<VaultEntry[] | null>(null)
  const [egress, setEgress] = useState<Map<string, AgentEgress> | null>(null)
  const [refusals, setRefusals] = useState<EgressRejection[]>([])
  // the file fence's refusals today, per agent and project (server fence-refusals.ts)
  const [fileRefused, setFileRefused] = useState<Map<string, FenceRefusedAgent>>(new Map())
  const openSession = useStore((s) => s.openSession)
  const [openId, setOpenId] = useState<string | null>(null)
  const descriptors = useHarnessDescriptors()

  useEffect(() => {
    let cancelled = false
    Promise.resolve(api.territory.get())
      .then((v) => {
        if (cancelled) return
        if (!v || !Array.isArray(v.privatePaths)) {
          setSaved(null)
          return
        }
        setSaved(v.privatePaths)
        setDraft(v.privatePaths.join('\n'))
        setEnabled(Array.isArray(v.enabled) ? v.enabled : null)
        setFenceFacts(new Map((Array.isArray(v.agents) ? v.agents : []).map((a) => [a.id, a])))
      })
      .catch(() => {
        if (!cancelled) setSaved(null)
      })
    Promise.resolve(api.vault.list())
      .then((v) => {
        if (!cancelled && Array.isArray(v)) setVault(v)
      })
      .catch(() => {
        /* the secrets cells stay quiet */
      })
    Promise.resolve(api.territory.egress())
      .then((v) => {
        if (!cancelled && v && Array.isArray(v.agents)) setEgress(new Map(v.agents.map((a) => [a.id, a])))
      })
      .catch(() => {
        /* an older server: no network surface yet */
      })
    Promise.resolve(api.territory.egressRejections({ limit: 500 }))
      .then((r) => {
        if (!cancelled && Array.isArray(r)) setRefusals(r)
      })
      .catch(() => {
        /* owner-only rows; none to count */
      })
    Promise.resolve(api.territory.refused())
      .then((r) => {
        if (!cancelled && Array.isArray(r)) setFileRefused(new Map(r.map((x) => [x.agentId, x])))
      })
      .catch(() => {
        /* an older server, or not the owner: nothing to count */
      })
    return () => {
      cancelled = true
    }
  }, [])

  const roster = useMemo(() => agents.filter((a) => a.id !== MASTER_ID && !a.archived), [agents])
  const today = useMemo(() => refusedToday(refusals), [refusals])
  if (saved === null) {
    return (
      <Section title="Territory">
        <p data-testid="territory-absent">This Silos server doesn’t fence agents yet — restart it after updating.</p>
      </Section>
    )
  }
  const lines = draft
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '')
  const dirty = saved !== undefined && lines.join('\n') !== saved.join('\n')
  const nameOf = (id: string | null): string => (id === null ? 'you' : agentNameIn(agents, id))

  // An engine whose fence denies kinds there (ui.territoryFenced) says what it
  // covers; Claude Code's row stays as it always was.
  const otherHarness = (id: string): TerritoryAgent | null => {
    const h = fenceFacts.get(id)
    return h && descriptorIn(descriptors, h.harness).ui.territoryFenced && h.fenced.length > 0 ? h : null
  }
  // configured private paths an agent is NOT kept out of (it works inside or
  // around one) — the only per-agent private-path news
  const privateExceptions = (scope: FenceScope): string[] => {
    const kept = new Set(scope.blocked.filter((b) => b.kind === 'private').flatMap((b) => b.paths))
    return (saved ?? []).map((p) => p.replace(/\/+$/, '')).filter((p) => !kept.has(p))
  }
  // the extra sentence of each engine present (ui.territoryNote), once each, in agent order
  const notes = [
    ...new Set(
      roster.flatMap((a) => {
        const h = fenceFacts.get(a.id)
        const note = h ? descriptorIn(descriptors, h.harness).ui.territoryNote : null
        return note ? [note] : []
      }),
    ),
  ]
  const engineLabelOf = (a: AgentView): string => fenceFacts.get(a.id)?.label ?? (a.framework ? descriptorIn(descriptors, a.framework).label : 'its engine')

  async function toggleFence(id: string): Promise<void> {
    if (enabled === null) return
    const next = enabled.includes(id) ? enabled.filter((x) => x !== id) : [...enabled, id]
    setGateError(null)
    try {
      const r = await api.territory.setEnabled(next)
      setEnabled(Array.isArray(r.enabled) ? r.enabled : next)
    } catch (err) {
      setGateError(err instanceof Error ? err.message : String(err))
    }
  }

  async function save(): Promise<void> {
    setStatus('saving')
    setError(null)
    try {
      const r = await api.territory.set(lines)
      setSaved(r.privatePaths)
      setDraft(r.privatePaths.join('\n'))
      setStatus('saved')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setStatus('idle')
    }
  }

  // one row per agent at every width; a phone keeps three narrow columns for
  // the marks alone
  const ROW_GRID =
    'grid grid-cols-[minmax(0,1fr)_2.75rem_3.25rem_3.5rem] items-center gap-x-2 sm:grid-cols-[minmax(0,1fr)_7.5rem_8rem_8.5rem] sm:gap-x-3 sm:gap-y-2'
  return (
    <Section
      title="Territory"
      description="What holds each agent, surface by surface: the files it can touch, the secrets it can use, the hosts it can call. Each surface says what holds it — and what doesn't."
    >
      {saved === undefined ? (
        <p>Loading…</p>
      ) : (
        <>
          <ProjectsFolderRow />
          {roster.length > 0 ? (
            <div data-testid="territory-roster">
              <div className={`${ROW_GRID} hidden pb-1.5 text-[11px] text-ink-3 sm:grid`}>
                <span>Agent</span>
                <span>Files</span>
                <span>Secrets</span>
                <span>Network</span>
              </div>
              <div className={`${ROW_GRID} pb-1.5 text-center text-[11px] text-ink-3 sm:hidden`} aria-hidden="true">
                <span />
                <span>Files</span>
                <span>Secrets</span>
                <span>Network</span>
              </div>
              <ul className="border-t border-line">
                {roster.map((a) => {
                  const on = enabled?.includes(a.id) ?? false
                  const facts = fenceFacts.get(a.id)
                  const other = otherHarness(a.id)
                  const secrets = vault ? secretsOf(vault, a.id, a.folder) : null
                  const eg = egress?.get(a.id)
                  const refused = today.get(a.id) ?? 0
                  const isOpen = openId === a.id
                  return (
                    <li key={a.id} className="border-b border-line">
                      <div className={`${ROW_GRID} py-2.5`}>
                        <div className="min-w-0">
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            onClick={() => setOpenId(isOpen ? null : a.id)}
                            className="flex w-full min-w-0 items-center gap-1.5 text-left text-[13px] text-ink hover:text-terracotta-strong"
                          >
                            <ChevronRight
                              size={13}
                              aria-hidden="true"
                              className={`shrink-0 text-ink-3 transition-transform duration-150 ${isOpen ? 'rotate-90' : ''}`}
                            />
                            <span className="truncate">
                              {a.emoji ? `${a.emoji} ` : ''}
                              {a.name}
                            </span>
                          </button>
                          {/* what the file fence refused today, by the project of the path —
                              the door opens the row on the conversations where it happened */}
                          {(fileRefused.get(a.id)?.buckets ?? []).map((b) => (
                            <button
                              key={b.project ?? ''}
                              type="button"
                              onClick={() => setOpenId(a.id)}
                              data-testid={`file-refused-${a.id}`}
                              className="block pl-[19px] text-left text-[11px] text-[var(--health-amber)] hover:underline"
                            >
                              {b.count} refused {b.project ? `in ${basename(b.project)}` : 'elsewhere'} ›
                            </button>
                          ))}
                          {/* on a phone the refusals ride under the name — the Network cell is a dot alone */}
                          {refused > 0 ? (
                            <span
                              className="block pl-[19px] text-[11px] text-[var(--health-amber)] sm:hidden"
                              aria-hidden="true"
                              data-testid={`refused-phone-${a.id}`}
                            >
                              {refused} refused today
                            </span>
                          ) : null}
                        </div>
                        <div className="contents">
                          <Cell label="Files">
                            {a.folder == null ? (
                              <>
                                <HoldMark hold="none" />
                                <PhoneDash />
                                <span className={`text-ink-3 ${WORDS}`}>no folder</span>
                              </>
                            ) : enabled !== null ? (
                              <FenceSwitch id={a.id} name={a.name} on={on} onToggle={() => void toggleFence(a.id)} />
                            ) : null}
                          </Cell>
                          <Cell label="Secrets">
                            {secrets ? (
                              <>
                                <HoldMark hold={secrets.hold} />
                                {secrets.hold === 'none' ? <PhoneDash /> : null}
                                <span className={`${WORDS} ${secrets.hold === 'none' ? 'text-ink-3' : 'text-ink'}`}>{secretsWords(secrets)}</span>
                              </>
                            ) : null}
                          </Cell>
                          <Cell label="Network">
                            {eg ? (
                              <>
                                <HoldMark hold={eg.mode === 'allowlist' ? 'held' : 'open'} />
                                <span className={`min-w-0 ${WORDS}`}>
                                  <span className={eg.mode === 'allowlist' ? 'text-ink' : 'text-ink-2'}>
                                    {eg.mode === 'allowlist' ? (eg.hosts.length === 0 ? 'allowlist, engine only' : `allowlist of ${eg.hosts.length}`) : 'open'}
                                  </span>
                                  {refused > 0 ? (
                                    <span className="block text-[11px] text-[var(--health-amber)]" data-testid={`refused-${a.id}`}>
                                      {refused} refused today
                                    </span>
                                  ) : null}
                                </span>
                              </>
                            ) : null}
                          </Cell>
                        </div>
                      </div>
                      {isOpen ? (
                        <div className="mb-3 rounded-md bg-panel/60 px-3 sm:ml-5" data-testid={`territory-agent-${a.id}`}>
                          <Band name="Files">
                            {a.folder == null ? (
                              <p>No folder — nothing on disk to fence.</p>
                            ) : (
                              <>
                                {facts?.scope ? (
                                  <FenceScopeLines
                                    scope={facts.scope}
                                    on={on}
                                    kept={false}
                                    preview
                                    privateExceptions={on ? privateExceptions(facts.scope) : []}
                                  />
                                ) : (
                                  <span className="font-mono">{a.folder}</span>
                                )}
                                {other ? (
                                  <span data-testid={`fence-harness-${a.id}`} className="mt-1 block">
                                    on {other.label}: {other.fenced.join(' · ')} kept out
                                  </span>
                                ) : null}
                              </>
                            )}
                          </Band>
                          {fileRefused.get(a.id) ? (
                            <Band name="Refused today">
                              <ul className="space-y-2" data-testid={`file-refused-band-${a.id}`}>
                                {fileRefused.get(a.id)!.buckets.map((b) => (
                                  <li key={b.project ?? ''}>
                                    <p className="text-ink">
                                      {b.count}{' '}
                                      {b.project ? (
                                        <>
                                          in <span className="font-mono">{basename(b.project)}</span>
                                        </>
                                      ) : (
                                        'elsewhere — in no project'
                                      )}
                                    </p>
                                    <ul className="mt-0.5">
                                      {b.conversations.map((c) => (
                                        <li key={`${c.folder}/${c.id}`}>
                                          <button
                                            type="button"
                                            onClick={() => void openSession(c.folder, c.id)}
                                            className="text-left hover:text-terracotta-strong"
                                          >
                                            {a.sessions.find((x) => x.id === c.id)?.title || 'a conversation'}
                                            <span className="text-ink-3">
                                              {' '}
                                              · {c.count} · {relTimeOf(c.lastAt) ?? ''} ›
                                            </span>
                                          </button>
                                        </li>
                                      ))}
                                    </ul>
                                  </li>
                                ))}
                              </ul>
                            </Band>
                          ) : null}
                          <Band name="Secrets">
                            {secrets ? <SecretsBand agent={a} secrets={secrets} nameOf={nameOf} /> : <p>The Vault could not be read.</p>}
                          </Band>
                          <Band name="Network">
                            {eg ? (
                              <NetworkBand
                                agent={a}
                                egress={eg}
                                engineLabel={engineLabelOf(a)}
                                secrets={secrets ?? { signed: [], delivered: [], hold: 'none' }}
                                onChange={(next) => setEgress((m) => new Map(m ?? []).set(next.id, next))}
                              />
                            ) : (
                              <p>This server does not run the egress proxy yet.</p>
                            )}
                          </Band>
                        </div>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
              {gateError ? <p className="mt-2 font-mono text-[11px] text-terracotta-strong">{gateError}</p> : null}
              <p className="mt-2 text-[11px] leading-relaxed text-ink-3">
                A new agent is born fenced. While its files are open it stays on «Only when told». Every agent meets the API as itself, with its own token.
              </p>
            </div>
          ) : null}

          <div className="mt-8">
            <Surfaces engineNotes={notes} />
          </div>

          <div className="mt-6">
            <label htmlFor="territory-private" className="text-sm text-ink">
              Private paths{' '}
              <span className="text-ink-2">
                — every fenced agent is kept out of them (one per line; <span className="font-mono">~</span> allowed)
              </span>
            </label>
            <textarea
              id="territory-private"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value)
                setStatus('idle')
              }}
              rows={Math.min(10, Math.max(3, draft.split('\n').length + 1))}
              spellCheck={false}
              className="mt-2 w-full resize-y rounded-md border border-line bg-panel px-2.5 py-2 font-mono text-xs leading-relaxed text-ink"
            />
            <div className="mt-2 flex items-center gap-3">
              <button type="button" onClick={() => void save()} disabled={status === 'saving' || !dirty} aria-label="Save private paths" className={QUIET_BTN}>
                {status === 'saving' ? 'Saving…' : 'Save'}
              </button>
              {status === 'saved' && !dirty ? <span className="text-xs text-ink-2">Saved.</span> : null}
              <span className="text-[11px] text-ink-3">A running console picks a change up when it restarts.</span>
            </div>
            {error ? <p className="mt-2 font-mono text-[11px] text-terracotta-strong">{error}</p> : null}
          </div>
        </>
      )}
    </Section>
  )
}

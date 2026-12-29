// Messages between agents: one JSON file per
// message, <dataDir>/messages/<to>/<id>.json (0600) — the SERVER's store:
// fenced from every agent (`messages` is in territory.ts DATA_DIR_DENIED)
// and under the restore seal (seal-regimes.ts `messages`). Agents read
// their inbox through the API (GET /api/agents/<self>/messages), never by
// file: «read» is the server's word only if no agent can mark, delete or
// forge a message by editing the store.
//
// MEMORY IS THE TRUTH while the server lives (the restore regime): the
// store loads the directory once at boot (after the seal's boot has set
// aside whatever changed while Silos was off) and from then on serves what
// it wrote. A file that APPEARED in the dir is never served (the seal sets
// it aside and its row's «Keep the edit» is the only way in — adopt()); an
// edited or deleted one keeps being served as Silos wrote it (the seal puts
// its copy back). Every write goes through the seal (seal-hooks.ts) — in a
// test without a seal, an atomic write as always.
//
// No message wakes anyone: work that cannot wait is a task.
import { randomInt } from 'node:crypto'
import { replaceOwnFile } from './replace-file.js'
import { lstatSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { sealHooks } from './seal-hooks.js'
import { listContained, readContainedText } from './safe-file.js'
import { OWNERS_DESK } from './project-scope.js'
import { SILOS_AUTHOR } from './system-author.js'
import { TRASH_KEEP_MS } from './trash-purge.js'
import { AGENT_MESSAGE_STATES, type AgentAnswer, type AgentMessage, type AgentMessageState } from './types.js'

export type { AgentAnswer, AgentMessage, AgentMessageState } from './types.js'

/** The store's directory under the data dir. */
export const MESSAGES_DIR = 'messages'

// what a recipient may say when it closes a message (PATCH … answer)
export const ANSWER_MAX = 1000

// Retention: an inbox would otherwise grow forever. A DELIVERED message
// (read / answered) whose last state change — the file's mtime: every write
// rewrites it — is older than this window is deleted. Unread (new) and
// needs_owner (still waiting on a person) are never pruned, whatever their
// age, nor is an answer somebody still has to be told. The same 30 days the trash keeps (trash-purge.ts). Deleted, not moved
// to the trash: these are Silos' own records, already handled a month ago.
export const MESSAGE_KEEP_MS = TRASH_KEEP_MS
const PRUNABLE: readonly AgentMessageState[] = ['read', 'answered']

// `<ms base36>-<6 random base36>`: sortable by creation, one path segment.
const MESSAGE_ID = /^[0-9a-z]+-[0-9a-z]{6}$/
// an agent id as the registry mints it — one path segment
const AGENT_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/
const B36 = '0123456789abcdefghijklmnopqrstuvwxyz'
// The one size limit: no file over it is written, adopted or loaded. A send
// keeps MESSAGE_ROOM of it free for what is stamped later (the answer, the
// outcome, readOutside), so an accepted message never outgrows the loader.
export const MESSAGE_MAX_BYTES = 256 * 1024
const MESSAGE_ROOM = 16 * 1024
const KB = (n: number): number => Math.ceil(n / 1024)

export class MessageTooLong extends Error {
  constructor(bytes: number) {
    super(
      `this message takes ${KB(bytes)} KB and one holds at most ${KB(MESSAGE_MAX_BYTES - MESSAGE_ROOM)} KB — put the long report in a file in a subfolder of context/<your id>/ and name that file in the message`,
    )
  }
}

// Who may move a message where — the ONE table. Nothing returns to `new`;
// what waits on the owner leaves only answered (or settled by the owner);
// an answered one takes only a newer answer.
const NEXT: Record<'agent' | 'owner', Record<AgentMessageState, readonly AgentMessageState[]>> = {
  agent: {
    new: ['read', 'answered', 'needs_owner'],
    read: ['read', 'answered', 'needs_owner'],
    needs_owner: ['needs_owner', 'answered'],
    answered: ['answered'],
  },
  owner: {
    new: ['read', 'answered', 'needs_owner'],
    read: ['read', 'answered', 'needs_owner'],
    needs_owner: ['needs_owner', 'read', 'answered'],
    answered: ['answered'],
  },
}
const NEXT_STEP: Record<AgentMessageState, string> = {
  new: 'mark it read, answered (with an "answer") or needs_owner',
  read: 'mark it answered (with an "answer") or needs_owner, or leave it as it is',
  needs_owner: 'it waits on the owner: leave it there, or close it with {"state":"answered","answer":"<what was done>"}',
  answered: 'it is closed: nothing is left to do, or send {"state":"answered","answer":"…"} again to replace the answer',
}

/** A state change the table does not allow: names the current state and the next step. */
export class TransitionRefused extends Error {
  constructor(from: AgentMessageState, to: AgentMessageState) {
    super(`this message is ${from} and cannot become ${to}${from === to ? ' without an answer' : ''} — ${NEXT_STEP[from]}`)
  }
}

function assertTransition(from: AgentMessageState, to: AgentMessageState, by: 'agent' | 'owner', words: boolean): void {
  if (!NEXT[by][from].includes(to)) throw new TransitionRefused(from, to)
  if (by === 'agent' && from === 'needs_owner' && to === 'answered' && !words) throw new TransitionRefused(from, to)
}

// ids that write messages but read no inbox
const NO_INBOX = new Set(['owner', SILOS_AUTHOR, OWNERS_DESK])
const outcomeKey = (m: AgentMessage): string => `answer:${m.id}.${(Date.parse(m.outcome!.at) || 0).toString(36)}`
// the fields a message carries — anything else is not a message of this
// store (no tolerant reader: `urgent`/`delivery` left with the move)
const FIELDS = new Set(['id', 'from', 'to', 'at', 'text', 'state', 'replyTo', 'answer', 'run', 'readOutside', 'root', 'outcome'])

// the ms part never repeats nor goes back within a process: two messages
// sent in the same millisecond keep their creation order (lists sort by
// `at`, then by id — a random suffix alone would shuffle them)
let lastIdMs = 0
function newId(): string {
  const ms = Math.max(Date.now(), lastIdMs + 1)
  lastIdMs = ms
  let rand = ''
  for (let i = 0; i < 6; i++) rand += B36[randomInt(36)]
  return `${ms.toString(36)}-${rand}`
}

export function isMessageState(s: unknown): s is AgentMessageState {
  return typeof s === 'string' && (AGENT_MESSAGE_STATES as readonly string[]).includes(s)
}

function parseOutcome(raw: unknown): AgentMessage['outcome'] | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  if (typeof o.by !== 'string' || typeof o.at !== 'string' || typeof o.words !== 'boolean') return null
  if (!Array.isArray(o.tell) || !o.tell.every((x) => typeof x === 'string')) return null
  return { by: o.by, at: o.at, words: o.words, tell: [...(o.tell as string[])] }
}

/** A stored message, strictly: every required field, no unknown one. */
export function parseMessage(raw: unknown): AgentMessage | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  for (const k of Object.keys(o)) if (!FIELDS.has(k)) return null
  if (typeof o.id !== 'string' || !MESSAGE_ID.test(o.id)) return null
  if (typeof o.from !== 'string' || o.from === '' || typeof o.to !== 'string' || !AGENT_ID.test(o.to)) return null
  if (typeof o.at !== 'string' || typeof o.text !== 'string' || !isMessageState(o.state)) return null
  if (o.replyTo !== undefined && typeof o.replyTo !== 'string') return null
  if (o.answer !== undefined && typeof o.answer !== 'string') return null
  if (o.run !== undefined && typeof o.run !== 'string') return null
  if (o.readOutside !== undefined && !(Array.isArray(o.readOutside) && o.readOutside.every((x) => typeof x === 'string'))) return null
  if (o.root !== undefined && o.root !== 'mission') return null
  const outcome = o.outcome === undefined ? undefined : parseOutcome(o.outcome)
  if (outcome === null) return null
  return {
    id: o.id,
    from: o.from,
    to: o.to,
    at: o.at,
    text: o.text,
    state: o.state,
    ...(typeof o.replyTo === 'string' ? { replyTo: o.replyTo } : {}),
    ...(typeof o.answer === 'string' && o.answer !== '' ? { answer: o.answer } : {}),
    ...(typeof o.run === 'string' && o.run !== '' ? { run: o.run } : {}),
    ...(Array.isArray(o.readOutside) && o.readOutside.length > 0 ? { readOutside: [...(o.readOutside as string[])] } : {}),
    ...(o.root === 'mission' ? { root: 'mission' as const } : {}),
    ...(outcome ? { outcome } : {}),
  }
}

/** «Keep the edit» of a message file (seals.ts registerDir): it must be a
 *  message, and the one its path names. */
export function validateMessageFile(bytes: Buffer, rel: string): string | null {
  if (bytes.length > MESSAGE_MAX_BYTES) return `larger than a message may be (${KB(MESSAGE_MAX_BYTES)} KB)`
  let raw: unknown
  try {
    raw = JSON.parse(bytes.toString('utf8'))
  } catch {
    return 'not JSON'
  }
  const m = parseMessage(raw)
  if (!m) return 'not a message (id, from, to, at, text and state — nothing else)'
  const parts = rel.split('/')
  if (parts.length !== 3 || parts[0] !== MESSAGES_DIR || parts[1] !== m.to || parts[2] !== `${m.id}.json`) return 'its path does not name this message'
  return null
}

// An answer is one paragraph: trimmed, every whitespace run (newlines
// included) one space. Null = not a usable answer (empty, or too long).
export function normalizeAnswer(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.replace(/\s+/g, ' ').trim()
  return s === '' || s.length > ANSWER_MAX ? null : s
}

export class MessageStore {
  private byAgent = new Map<string, Map<string, AgentMessage>>()
  readonly dir: string

  constructor(
    private dataDir: string,
    private opts: { now?: () => number } = {},
  ) {
    this.dir = join(dataDir, MESSAGES_DIR)
    this.load()
  }

  /** Read the directory into memory (boot; a test reloads). Whatever is
   *  skipped is said — its name and why, never its content. */
  load(): void {
    this.byAgent.clear()
    let agents: string[]
    try {
      agents = readdirSync(this.dir)
    } catch {
      return
    }
    for (const agentId of agents) {
      const d = join(this.dir, agentId)
      let inboxDir = false
      try {
        inboxDir = AGENT_ID.test(agentId) && lstatSync(d).isDirectory()
      } catch {
        inboxDir = false
      }
      if (!inboxDir) {
        console.warn(`messages: ${JSON.stringify(agentId)} is not an inbox — not served`)
        continue
      }
      for (const name of listContained(d)) {
        let text: string | null = null
        let why = 'not a message file'
        if (name.endsWith('.json')) {
          try {
            text = readContainedText(d, name, { maxBytes: MESSAGE_MAX_BYTES })
            why = 'gone'
          } catch (err) {
            why = err instanceof Error ? err.message : 'unreadable'
          }
        }
        if (text === null) {
          console.warn(`messages: ${agentId}/${JSON.stringify(name)} skipped — ${why}`)
          continue
        }
        let m: AgentMessage | null = null
        try {
          m = parseMessage(JSON.parse(text))
        } catch {
          m = null
        }
        if (!m || m.to !== agentId || name !== `${m.id}.json`) {
          console.warn(`messages: ${agentId}/${name} is not a message of this store — not served`)
          continue
        }
        this.inbox(agentId, true).set(m.id, m)
      }
    }
  }

  private inbox(agentId: string, create: true): Map<string, AgentMessage>
  private inbox(agentId: string, create?: false): Map<string, AgentMessage> | undefined
  private inbox(agentId: string, create = false): Map<string, AgentMessage> | undefined {
    let box = this.byAgent.get(agentId)
    if (!box && create) {
      box = new Map()
      this.byAgent.set(agentId, box)
    }
    return box
  }

  private fileOf(m: Pick<AgentMessage, 'to' | 'id'>): string {
    return join(this.dir, m.to, `${m.id}.json`)
  }

  // through the seal (copy → file → cache); without one, tmp + rename
  // `room`: the bytes that must stay free under the limit
  private persist(m: AgentMessage, room = 0): void {
    const file = this.fileOf(m)
    const text = JSON.stringify(m, null, 2) + '\n'
    const bytes = Buffer.byteLength(text)
    if (bytes + room > MESSAGE_MAX_BYTES) throw new MessageTooLong(bytes)
    mkdirSync(join(this.dir, m.to), { recursive: true, mode: 0o700 })
    if (sealHooks().write?.(file, text, 0o600) === true) return
    replaceOwnFile(file, text)
  }

  private drop(m: AgentMessage): void {
    const file = this.fileOf(m)
    if (sealHooks().remove?.(file) !== true) rmSync(file, { force: true })
    this.inbox(m.to)?.delete(m.id)
  }

  send(m: { from: string; to: string; text: string; replyTo?: string; run?: string; root?: 'mission' }): AgentMessage {
    if (!AGENT_ID.test(m.to)) throw new Error(`no inbox for «${m.to}»`)
    const msg: AgentMessage = {
      id: newId(),
      from: m.from,
      to: m.to,
      at: new Date(this.opts.now?.() ?? Date.now()).toISOString(),
      text: m.text,
      state: 'new',
      ...(m.replyTo !== undefined ? { replyTo: m.replyTo } : {}),
      ...(m.run !== undefined && m.run !== '' ? { run: m.run } : {}),
      ...(m.root === 'mission' ? { root: 'mission' as const } : {}),
    }
    this.persist(msg, MESSAGE_ROOM)
    this.inbox(msg.to, true).set(msg.id, msg)
    return { ...msg }
  }

  list(agentId: string, state?: AgentMessageState): AgentMessage[] {
    const box = this.inbox(agentId)
    if (!box) return []
    return [...box.values()]
      .filter((m) => state === undefined || m.state === state)
      .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
      .map((m) => ({ ...m }))
  }

  /** What `from` sent, across every inbox — the agent page's «Sent»
   *  (the store is keyed by recipient; this is the one read by sender). */
  sentBy(from: string): AgentMessage[] {
    const out: AgentMessage[] = []
    for (const box of this.byAgent.values()) for (const m of box.values()) if (m.from === from) out.push({ ...m })
    return out.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
  }

  get(agentId: string, id: string): AgentMessage | null {
    const m = this.inbox(agentId)?.get(id)
    return m ? { ...m } : null
  }

  /** A message by id, whatever inbox holds it (who
   *  sent it — a message of its own is no signal — and its root). */
  find(id: string): AgentMessage | null {
    for (const box of this.byAgent.values()) {
      const m = box.get(id)
      if (m) return { ...m }
    }
    return null
  }

  /** Every inbox's agent id (the ones holding at least one message). */
  agentIds(): string[] {
    return [...this.byAgent].filter(([, b]) => b.size > 0).map(([id]) => id)
  }

  /** Move a message (TransitionRefused when the table says no). `answer`
   *  (already normalised — normalizeAnswer) rides along when given. `by`:
   *  'owner', or the recipient. An answer — and whatever the owner settles
   *  of what was handed to them — leaves an outcome to tell: to the sender,
   *  and to the recipient that handed it over. */
  setState(agentId: string, id: string, state: AgentMessageState, answer?: string, by: string = agentId): AgentMessage | null {
    const held = this.inbox(agentId)?.get(id)
    if (!held) return null
    assertTransition(held.state, state, by === 'owner' ? 'owner' : 'agent', answer !== undefined)
    // nothing said again: nothing to rewrite, nobody to tell twice
    if (held.state === state && (answer === undefined || answer === held.answer)) return { ...held }
    return this.rewrite(agentId, id, (m) => {
      const { outcome: before, ...rest } = m
      const next: AgentMessage = { ...rest, state, ...(answer !== undefined ? { answer } : {}) }
      const settled = state === 'answered' || (state === 'read' && m.state === 'needs_owner')
      if (!settled) return next
      const handedOver = by === 'owner' && (m.state === 'needs_owner' || m.state === 'answered')
      const tell = [...new Set([m.from, ...(handedOver ? [m.to] : []), ...(before?.tell ?? [])])].filter(
        (x) => x !== by && !NO_INBOX.has(x) && AGENT_ID.test(x),
      )
      if (tell.length === 0) return next
      // never the same moment twice: the outcome's key is its message + when
      const at = Math.max(this.opts.now?.() ?? Date.now(), before ? (Date.parse(before.at) || 0) + 1 : 0)
      return { ...next, outcome: { by, at: new Date(at).toISOString(), words: answer !== undefined, tell } }
    })
  }

  /** The outcomes `agentId` still has to be told, oldest first. */
  answersFor(agentId: string): AgentAnswer[] {
    const out: AgentAnswer[] = []
    for (const box of this.byAgent.values()) {
      for (const m of box.values()) {
        if (!m.outcome?.tell.includes(agentId)) continue
        out.push({
          key: outcomeKey(m),
          id: m.id,
          from: m.from,
          to: m.to,
          by: m.outcome.by,
          at: m.outcome.at,
          text: m.text,
          state: m.state,
          ...(m.outcome.words && m.answer !== undefined ? { answer: m.answer } : {}),
          mine: m.from === agentId,
        })
      }
    }
    return out.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
  }

  /** `agentId` was told these outcomes whole (their keys: one answered again
   *  since is another key, and stays to be told). The keys marked. */
  markAnswersSeen(agentId: string, keys: Iterable<string>): string[] {
    const out: string[] = []
    for (const key of new Set(keys)) {
      const id = /^answer:([^.]+)\./.exec(key)?.[1]
      const m = id ? this.find(id) : null
      if (!m?.outcome?.tell.includes(agentId) || outcomeKey(m) !== key) continue
      const { by, at, words, tell } = m.outcome
      if (this.rewrite(m.to, m.id, (x) => ({ ...x, outcome: { by, at, words, tell: tell.filter((a) => a !== agentId) } }))) out.push(key)
    }
    return out
  }

  /** the server marks `read` what a recipient's turn was served — only
   *  the ones still `new` (an answered one stays answered). The ids marked. */
  markRead(agentId: string, ids: Iterable<string>): string[] {
    const out: string[] = []
    for (const id of new Set(ids)) {
      const m = this.inbox(agentId)?.get(id)
      if (!m || m.state !== 'new') continue
      if (this.rewrite(agentId, id, (x) => ({ ...x, state: 'read' }))) out.push(id)
    }
    return out
  }

  /** the final readOutside of a run onto every message it
   *  sent (merged, deduplicated). How many changed. */
  restampRun(from: string, run: string, readOutside: readonly string[]): number {
    if (readOutside.length === 0) return 0
    let n = 0
    for (const box of this.byAgent.values()) {
      for (const m of [...box.values()]) {
        if (m.from !== from || m.run !== run) continue
        const merged = [...new Set([...(m.readOutside ?? []), ...readOutside])]
        if (merged.length === (m.readOutside?.length ?? 0)) continue
        try {
          if (this.rewrite(m.to, m.id, (x) => ({ ...x, readOutside: merged }))) n++
        } catch (err) {
          console.warn(`messages: ${m.to}/${m.id} not re-stamped —`, err instanceof Error ? err.message : err)
        }
      }
    }
    return n
  }

  private rewrite(agentId: string, id: string, fn: (m: AgentMessage) => AgentMessage): AgentMessage | null {
    const m = this.inbox(agentId)?.get(id)
    if (!m) return null
    const next = fn({ ...m })
    this.persist(next)
    this.inbox(agentId, true).set(id, next)
    return { ...next }
  }

  /** «Keep the edit» of a message file (seals.ts onAdopt): the bytes the
   *  owner kept become the message the store serves. */
  adopt(bytes: Buffer, rel: string): void {
    let m: AgentMessage | null = null
    try {
      m = parseMessage(JSON.parse(bytes.toString('utf8')))
    } catch {
      m = null
    }
    if (!m || validateMessageFile(bytes, rel) !== null) return
    this.inbox(m.to, true).set(m.id, m)
  }

  // Every inbox, MESSAGE_KEEP_MS by default; one failing entry never stops
  // the rest.
  prune(now = Date.now(), keepMs = MESSAGE_KEEP_MS): { removed: number } {
    let removed = 0
    for (const box of this.byAgent.values()) {
      for (const m of [...box.values()]) {
        if (!PRUNABLE.includes(m.state) || (m.outcome?.tell.length ?? 0) > 0) continue
        try {
          const mtime = statSync(this.fileOf(m)).mtimeMs
          if (now - mtime <= keepMs) continue
          this.drop(m)
          removed++
        } catch {
          /* gone or unreadable — the next pass retries */
        }
      }
    }
    return { removed }
  }
}

// What waits in an inbox, for the overview: `new` = unread.
export function inboxCounts(list: readonly AgentMessage[]): { new: number } {
  return { new: list.filter((m) => m.state === 'new').length }
}

/** «replyTo names no message of yours»: a reply names a message the
 *  replier RECEIVED — one in its own inbox. */
export function replyToIsValid(store: Pick<MessageStore, 'get'>, replier: string, replyTo: string): boolean {
  return store.get(replier, replyTo) !== null
}

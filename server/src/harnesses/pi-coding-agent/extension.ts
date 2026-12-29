// harnesses/pi-coding-agent/extension — Silos' extension for Pi, loaded with
// `-e` by every launch Silos makes (paths.ts piExtensionPath). It runs INSIDE
// Pi, so it imports nothing from Silos and nothing Pi does not ship; it
// lives in this folder so it ships wherever the server does (as source under
// tsx, compiled in the package).
//
// What it does: registers the provider the launch runs on (below,
// registerProvider), says which session a console is on (reportSession), and
// enforces the agent's territory fence. Pi has no permission
// system; its `tool_call` event lets an extension block a call. The launch
// hands the fence in SILOS_PI_FENCE as JSON `{ read, edit, bash }` — lists
// of patterns (fence.ts). No variable: no fence.
//
// The refusal text starts with FENCE_REFUSAL (map.ts reads it back to count refusals) — change both sides together.

import { lstatSync, readlinkSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

const FENCE_REFUSAL = 'Denied by the Silos territory fence'

interface Fence {
  read: string[]
  edit: string[]
  bash: string[]
}

// a filesystem that ignores case reaches a denied path under another
// spelling: there the match ignores it too (a path not there yet cannot be
// canonicalised, so the real path alone does not cover it)
const CASELESS = process.platform === 'darwin' || process.platform === 'win32'

/** `**` crosses `/`, `*` stays inside one segment; a trailing `/**` also
 *  matches the folder itself. Everything else is literal. */
export function globToRegExp(raw: string): RegExp {
  const pattern = raw.normalize('NFC')
  let re = ''
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!
    if (c === '*' && pattern[i + 1] === '*') {
      re += '.*'
      i++
    } else if (c === '*') re += '[^/]*'
    else re += c.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${re.replace(/\/\.\*$/, '(?:/.*)?')}$`, CASELESS ? 'is' : 's')
}

/** The literal head of a path pattern: what a command must name to reach it. */
export function literalHead(pattern: string): string {
  const cut = pattern.search(/[*?[]/)
  return (cut === -1 ? pattern : pattern.slice(0, cut)).replace(/\/+$/, '')
}

/** The real path of `p`: links resolved as far as the path exists. */
function realOf(p: string): string {
  try {
    return realpathSync.native(p)
  } catch {
    const d = dirname(p)
    return d === p ? p : join(realOf(d), basename(p))
  }
}

/** Every path a tool's `path` may stand for: as written, with `~` and Pi's
 *  `@` file prefix read the way a tool would, with links resolved, and — for
 *  a link whose target does not exist yet, which a write would create — the
 *  target it names. A fence that matched only the spelling would be walked
 *  around with a link. */
export function spellingsOf(path: string, cwd: string): string[] {
  const raw = path.replace(/^@/, '')
  const expanded = raw === '~' || raw.startsWith('~/') ? join(homedir(), raw.slice(1)) : raw
  const abs = resolve(cwd, expanded)
  const out = new Set([resolve(cwd, path), abs, realOf(abs)])
  let at = abs
  for (let hops = 0; hops < 16; hops++) {
    let target: string
    try {
      if (!lstatSync(at).isSymbolicLink()) break
      target = readlinkSync(at)
    } catch {
      break
    }
    at = resolve(dirname(at), target)
    out.add(at)
    out.add(realOf(at))
  }
  return [...out]
}

export function parseFence(raw: string | undefined): Fence | null {
  if (!raw) return null
  try {
    const j = JSON.parse(raw) as Partial<Fence>
    const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
    return { read: list(j.read), edit: list(j.edit), bash: list(j.bash) }
  } catch {
    // an unreadable fence closes everything rather than opening it
    return { read: ['/**'], edit: ['/**'], bash: ['*'] }
  }
}

/** Why this call is refused, or null. `cwd` resolves a relative path. */
export function refusalOf(fence: Fence, toolName: string, input: Record<string, unknown>, cwd: string): string | null {
  const denied = (patterns: string[], path: string): boolean => {
    const spellings = spellingsOf(path, cwd).map((c) => c.normalize('NFC'))
    return patterns.some((p) => {
      // the pattern's own head may sit behind a link too
      const head = literalHead(p)
      const forms = head ? [p, realOf(head) + p.slice(head.length)] : [p]
      return forms.some((f) => spellings.some((c) => globToRegExp(f).test(c)))
    })
  }
  if (toolName === 'read' && typeof input.path === 'string' && denied(fence.read, input.path)) return `${FENCE_REFUSAL}: reading ${input.path}`
  if ((toolName === 'edit' || toolName === 'write') && typeof input.path === 'string' && denied(fence.edit, input.path))
    return `${FENCE_REFUSAL}: writing ${input.path}`
  if (toolName === 'bash' && typeof input.command === 'string') {
    const command = input.command
    // a rule is tried on the whole command and on each simple command inside
    // it (after `;`, `&&`, a pipe, `$(`, a quote of `sh -c`), without its
    // leading assignments and wrappers, and with its first word's basename:
    // `true; curl x`, `X=1 curl x` and `/usr/bin/curl x` are all `curl x`
    const rules = fence.bash.map(
      (p) =>
        new RegExp(
          `^${p
            .split('*')
            .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
            .join('.*')}$`,
          's',
        ),
    )
    const simple = (s: string): string[] => {
      let t = s.trim()
      for (let before = ''; before !== t;) {
        before = t
        t = t.replace(/^(?:[A-Za-z_]\w*=\S*\s+|(?:env|command|exec|nohup|time|sudo|builtin)\s+(?:-\S+\s+)*)/, '')
      }
      const [first = '', ...rest] = t.split(/\s+/)
      return t === '' ? [] : [t, [basename(first), ...rest].join(' ')]
    }
    const segments = [command, ...command.split(/&&|\|\||[;|&\n(){}`]|\$\(/), ...command.split(/["']/)].flatMap(simple)
    if (segments.some((seg) => rules.some((r) => r.test(seg)))) return `${FENCE_REFUSAL}: this command`
    const fold = (x: string): string => (CASELESS ? x.normalize('NFC').toLowerCase() : x.normalize('NFC'))
    const named = [...fence.read, ...fence.edit].map(literalHead).find((head) => head.length > 1 && fold(command).includes(fold(head)))
    if (named) return `${FENCE_REFUSAL}: the command names ${named}`
    // the same path spelled another way (relative, `~`, $HOME, a link): every
    // word of the command goes through the file tools' own check. A text
    // match cannot follow what the shell computes (a variable, a `cd`, a
    // glob): this narrows the gap, it does not close it.
    const words = [
      ...new Set(
        command
          .replace(/\$\{HOME\}|\$HOME\b/g, () => homedir())
          .split(/[\s;|&<>()="'`]+/)
          .filter(Boolean),
      ),
    ]
    // too long to check is refused, never waved through
    if (words.length > 5000) return `${FENCE_REFUSAL}: the command is too long to check`
    const hit = words.find((w) => denied([...fence.read, ...fence.edit], w))
    if (hit) return `${FENCE_REFUSAL}: the command names ${hit}`
  }
  return null
}

interface ToolCallEvent {
  toolName: string
  input?: Record<string, unknown>
}
interface ExtensionApi {
  on(event: 'tool_call', handler: (event: ToolCallEvent, ctx: { cwd?: string }) => { block: true; reason: string } | undefined): void
  on(event: 'session_start', handler: (event: unknown, ctx: { sessionManager: { getSessionId(): string } }) => void): void
  registerProvider(name: string, config: Record<string, unknown>): void
}

/** A key as the literal Pi's `apiKey` takes: `$` starts an environment
 *  reference and a leading `!` a command, each escaped with `$`. */
export function literalKey(key: string): string {
  return key.replace(/\$/g, '$$$$').replace(/^!/, '$!')
}

/** Where the launch's provider waits for the next load, inside this process
 *  alone. Pi runs the extension again on `/new`, `/resume`, `/fork` and
 *  `/reload`, each time over providers it has just emptied, and evaluates
 *  this file anew when the folder changed or on `/reload`: a variable of
 *  this module would not last. */
const KEPT = Symbol.for('silos.pi.provider')
type Registration = readonly [name: string, config: Record<string, unknown>]

/** The provider this launch runs on (provider.ts): SILOS_PI_PROVIDER names
 *  the registration, SILOS_PROVIDER_KEY carries the key. The key leaves this
 *  process's environment before any tool runs, so a command the agent
 *  starts does not inherit it; what later loads register comes from this
 *  process's memory, never from the environment again. */
function registerProvider(pi: ExtensionApi): void {
  const kept = globalThis as { [KEPT]?: Registration }
  const key = process.env.SILOS_PROVIDER_KEY
  delete process.env.SILOS_PROVIDER_KEY
  const raw = process.env.SILOS_PI_PROVIDER
  delete process.env.SILOS_PI_PROVIDER
  if (raw) {
    // a registration that cannot be read stops the launch: running on would
    // put the turn on the operator's own login instead of the provider chosen
    const reg = JSON.parse(raw) as { name?: unknown; config?: unknown }
    if (typeof reg.name !== 'string' || reg.name === '' || typeof reg.config !== 'object' || reg.config === null)
      throw new Error('SILOS_PI_PROVIDER is not a provider registration')
    if (!key) throw new Error(`no key for provider ${reg.name}`)
    // not enumerable: nothing that lists or prints the globals shows it
    Object.defineProperty(kept, KEPT, {
      value: [reg.name, { ...(reg.config as Record<string, unknown>), apiKey: literalKey(key) }],
      configurable: true,
      enumerable: false,
    })
  }
  const registration = kept[KEPT]
  if (registration) pi.registerProvider(registration[0], { ...registration[1] })
}

/** A console says which session it is on — at startup and after every
 *  `/new`, `/resume`, `/fork` or `/clone` — in the file its launch named
 *  (session-report.ts). A chat turn names none. The variable stays: Pi loads
 *  the extension again for each session. */
function reportSession(pi: ExtensionApi): void {
  const file = process.env.SILOS_PI_SESSION_REPORT
  if (!file) return
  pi.on('session_start', (_event, ctx) => {
    try {
      const tmp = `${file}.${process.pid}.tmp`
      writeFileSync(tmp, ctx.sessionManager.getSessionId() + '\n', { mode: 0o600 })
      renameSync(tmp, file) // the server never reads half an id
    } catch {
      /* a report that cannot be written never stops Pi */
    }
  })
}

export default function silos(pi: ExtensionApi): void {
  registerProvider(pi)
  reportSession(pi)
  const fence = parseFence(process.env.SILOS_PI_FENCE)
  if (!fence) return
  pi.on('tool_call', (event, ctx) => {
    const reason = refusalOf(fence, event.toolName, event.input ?? {}, ctx?.cwd ?? process.cwd())
    return reason ? { block: true, reason } : undefined
  })
}

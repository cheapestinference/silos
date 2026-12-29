// harnesses/acp/fence — the territory fence on an ACP agent. Silos sees only
// what the agent ASKS it: a permission request for a tool call, and file
// reads and writes the agent routes through its client. Those are checked
// against the fence here. What the agent does by itself — its own shell, its
// own file access when it does not ask — is outside any check Silos can
// make: on these engines the fence is PARTIAL, and Settings › Territory
// says so (index.ts territoryNote).

import { lstatSync, readlinkSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import type { FenceOverlay } from '../../territory.js'
import { RULE_RE, TOOL_MAP, type PermissionAction, type PermissionConfig } from '../fence-rules.js'

export interface AcpFence {
  read: string[]
  edit: string[]
  bash: string[]
}

export function acpFence(fence: FenceOverlay): AcpFence {
  const out: AcpFence = { read: [], edit: [], bash: [] }
  for (const rule of fence.permissions.deny) {
    const m = RULE_RE.exec(rule)
    const tool = m?.[1],
      arg = m?.[2]
    const kind = tool !== undefined && Object.hasOwn(TOOL_MAP, tool) ? TOOL_MAP[tool] : undefined
    if (!kind || !arg) continue
    // `//abs` is the rules' absolute-path form: one slash off gives `/abs`
    const pattern = kind === 'bash' ? arg : arg.replace(/^\/\//, '/')
    if (!out[kind].includes(pattern)) out[kind].push(pattern)
  }
  return out
}

export function acpFencePermission(fence: FenceOverlay): PermissionConfig {
  const f = acpFence(fence)
  const deny = (patterns: string[]): Record<string, PermissionAction> => Object.fromEntries(patterns.map((p) => [p, 'deny' as const]))
  return { read: deny(f.read), edit: deny(f.edit), bash: deny(f.bash) }
}

export const FENCE_REFUSAL = 'Denied by the Silos territory fence'
// a filesystem that ignores case reaches a denied path under another spelling
const CASELESS = process.platform === 'darwin' || process.platform === 'win32'

/** `**` crosses `/`, `*` stays inside one segment; a trailing `/**` also matches the folder itself. */
function globToRegExp(raw: string): RegExp {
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
function literalHead(pattern: string): string {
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

/** Every path `path` may stand for: as written, with `~`, with links
 *  resolved, and the target of a link that does not exist yet — a fence that
 *  matched only the spelling would be walked around with a link. */
function spellingsOf(path: string, cwd: string): string[] {
  const expanded = path === '~' || path.startsWith('~/') ? join(homedir(), path.slice(1)) : path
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

function denied(patterns: string[], path: string, cwd: string): boolean {
  const spellings = spellingsOf(path, cwd).map((c) => c.normalize('NFC'))
  return patterns.some((p) => {
    // the pattern's own head may sit behind a link too
    const head = literalHead(p)
    const forms = head ? [p, realOf(head) + p.slice(head.length)] : [p]
    return forms.some((f) => spellings.some((c) => globToRegExp(f).test(c)))
  })
}

/** Why the fence refuses this, or null: a path read or written, or a command
 *  (a command rule on the whole command and on each simple command inside
 *  it; and a command that names a denied path literally). */
export function fenceRefusal(fence: AcpFence | null, what: { read?: string; write?: string; command?: string }, cwd: string): string | null {
  if (!fence) return null
  if (what.read !== undefined && denied(fence.read, what.read, cwd)) return `${FENCE_REFUSAL}: reading ${what.read}`
  if (what.write !== undefined && denied(fence.edit, what.write, cwd)) return `${FENCE_REFUSAL}: writing ${what.write}`
  if (what.command !== undefined) {
    const command = what.command
    const rules = fence.bash.map(
      (p) =>
        new RegExp(
          `^${p
            .split('*')
            .map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
            .join('.*')}$`,
          's',
        ),
    )
    const simple = (x: string): string[] => {
      let t = x.trim()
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
    const named = [...fence.read, ...fence.edit].map(literalHead).find((h) => h.length > 1 && fold(command).includes(fold(h)))
    if (named) return `${FENCE_REFUSAL}: the command names ${named}`
    // the same path spelled another way (relative, `~`, $HOME, a link): every
    // word of the command goes through the path check. A text match cannot
    // follow what the shell computes (a variable, a `cd`, a glob): this
    // narrows the gap, it does not close it — the fence is partial here.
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
    const hit = words.find((w) => denied(fence.read, w, cwd) || denied(fence.edit, w, cwd))
    if (hit) return `${FENCE_REFUSAL}: the command names ${hit}`
  }
  return null
}

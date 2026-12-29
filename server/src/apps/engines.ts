// apps/engines.ts — the step `engines` (catalogs.md «Steps»): an app that
// drives coding agents finds the engines this kernel runs, each signed in to
// the account the OPERATOR picked for that app. The kernel lays a launcher
// under the engine's own command name in its corner of the app's data, at the
// head of the app's PATH. Each time the app starts the engine, the launcher
// reads the operator's choice, exports what points the engine at it and
// becomes the engine's own, unmodified binary: the app's environment carries
// none of it, and another choice reaches the next launch with nothing
// restarted. An account is an address, not a credential — the engine reads
// its own login. A keyed provider is the exception the operator picks
// knowingly: its key is in the choice's file (0600), which the app can read —
// or, for an engine that reads its account from a file, alone in one of the
// choice's own files beside it (`files`), and in no process's environment.
// No choice: the engine is signed in to nothing but what the app's own data
// holds.
//
// Neutral: what an account means, and which variables say the app chose one
// itself, is the engine's (HarnessProviderRules.accountEnv, appChoiceEnv).
import { existsSync, lstatSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { executableOnPath } from '../engine-path.js'
import type { LoginState } from '../harnesses/contract.js'
import { findHarness } from '../harnesses/registry.js'
import type { ResolvedProvider } from '../providers-store.js'
import { insideDir, KERNEL_DATA_DIR, shellWord, writePrivate } from './providers.js'

interface Handed {
  env: Record<string, string>
  files?: Readonly<Record<string, string>>
}

export interface AppEngine {
  id: string
  label: string
  command: string // the name the app runs it by
  path: string | null // its binary on this machine (null: not installed)
  // `key`: the credential that account hands the app (a keyed provider's); absent: it is only pointed at
  // `models`: the ones the operator may pick the main one of
  // `files`: small files the kernel keeps for the choice; `{dir}` in them and in `env` is their folder
  // `on`: its environment and files on one of `models`
  accounts: Array<{ id: string; label: string; key?: string; models?: readonly string[]; on?: (model: string) => Handed } & Handed>
  // variables that, already set at a launch, say the app chose for itself
  appChoice?: readonly string[]
}

const BIN = join(KERNEL_DATA_DIR, 'bin')
const CHOICES = join(KERNEL_DATA_DIR, 'engines')

// the engine `id` as an app may be given it (null: this kernel runs none of
// that id); `home`: the operator's, where the machine's own login lives
export function appEngine(id: string, providers: readonly ResolvedProvider[], home: string, pathEnv = process.env.PATH): AppEngine | null {
  const h = findHarness(id)
  const command = h?.binary?.command()
  if (!h || !command) return null
  const accounts = providers.flatMap((p) => {
    const a = h.providers.accountEnv?.(p, home) ?? null
    return a ? [{ id: p.id, label: p.label, ...a, ...(a.models ? { on: (m: string): Handed => h.providers.accountEnv!(p, home, m)! } : {}) }] : []
  })
  const name = command.split('/').pop()!
  return {
    id,
    label: h.label,
    command: name,
    path: isAbsolute(command) ? (existsSync(command) ? command : null) : executableOnPath(command, pathEnv),
    accounts,
    ...(h.providers.appChoiceEnv ? { appChoice: h.providers.appChoiceEnv } : {}),
  }
}

// whether the login of each account engine `id` can be given stands, by its id
// (a keyed provider has none and is left out)
export async function accountLogins(id: string, providers: readonly ResolvedProvider[], home: string): Promise<Record<string, LoginState>> {
  const ask = findHarness(id)?.providers.loginState
  if (!ask) return {}
  const said = await Promise.all(providers.map(async (p) => [p.id, await ask(p, home).catch((): LoginState => 'unknown')] as const))
  return Object.fromEntries(said.flatMap(([k, v]) => (v === null ? [] : [[k, v]])))
}

const NAME = /^[A-Z_][A-Z0-9_]*$/
const MARK = '# Written by Silos at every start of the app: do not edit.'

// The choice's file is data, never sourced: each line is split at its first
// `=`, a name outside NAME is skipped (the letters are spelled out: a range
// follows the locale) and the value is exported as it reads. The launcher's
// own variables are lower case, so no line of the file can name them.
function launcher(e: AppEngine, binary: string, choice: string): string {
  const names = (e.appChoice ?? []).filter((n) => NAME.test(n))
  const free = names.map((n) => `[ -z "\${${n}:-}" ]`).join(' && ') || 'true'
  // every variable one of the operator's accounts could set: none of an
  // earlier choice stays in what the app's processes inherited
  const theirs = [...new Set(e.accounts.flatMap((x) => Object.keys(x.env)))].filter((n) => NAME.test(n)).sort()
  return `#!/bin/sh
${MARK}
# Runs the engine installed on this machine, unmodified, on what its page in
# Silos says now — unless the app already chose for itself.
silos_choice=${shellWord(choice)}
if ${free}; then${theirs.length ? `\n  unset ${theirs.join(' ')}` : ''}
  [ -r "$silos_choice" ] && while IFS= read -r silos_line || [ -n "$silos_line" ]; do
    case $silos_line in *=*) ;; *) continue ;; esac
    silos_name=\${silos_line%%=*}
    case $silos_name in
      ''|[!ABCDEFGHIJKLMNOPQRSTUVWXYZ_]*|*[!ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_]*) continue ;;
    esac
    export "$silos_name=\${silos_line#*=}"
  done < "$silos_choice"
fi
exec ${shellWord(binary)} "$@"
`
}

// `<data>/.silos/bin` holding a launcher per engine given; answers the folder
export function layEngines(data: string, engines: readonly AppEngine[]): string {
  const dir = insideDir(data, BIN)
  for (const e of engines) {
    if (e.path === null) continue
    const file = join(dir, e.command)
    let st = null
    try {
      st = lstatSync(file)
    } catch {
      /* not there */
    }
    // a link is what an earlier kernel laid here
    if (st && !st.isSymbolicLink() && !(st.isFile() && readFileSync(file, 'utf8').startsWith(`#!/bin/sh\n${MARK}\n`)))
      throw new Error(`${file} is not Silos' own`)
    writePrivate(file, launcher(e, e.path, choiceFile(data, e.id)), 0o755)
  }
  return dir
}

export const choicesDir = (data: string): string => join(data, CHOICES)
const choiceFile = (data: string, engine: string): string => join(choicesDir(data), `${engine}.env`)
// the choice's own files (an engine's id holds no dot: never the name of a choice)
const filesDir = (data: string, engine: string): string => join(choicesDir(data), engine)
const FILE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/

// What the next launch of engine `e` runs on (null: nothing of the
// operator's — no file); `model`: their pick among the account's own (absent:
// the account's default). A credential's variable is named in a `# key` line,
// which the launcher skips and the log's pump masks by (machine.ts); a file
// that is a credential, in a `# key-file` line.
// The files are written first, in the order the engine gave them, and an
// earlier choice's go last: a launch in between finds one choice whole or a
// file missing, never the address of one with the key of another.
export function writeChoice(data: string, e: AppEngine, account: string | null, model?: string): void {
  const a = account === null ? undefined : e.accounts.find((x) => x.id === account)
  const dir = filesDir(data, e.id)
  if (!a) {
    rmSync(choiceFile(data, e.id), { force: true })
    rmSync(dir, { recursive: true, force: true })
    return
  }
  const on: Handed = model !== undefined && a.on && a.models?.includes(model) ? a.on(model) : a
  const put = (t: string): string => t.split('{dir}').join(dir)
  const vars = Object.entries(on.env).map(([k, v]) => [k, put(v)] as const)
  const files = Object.entries(on.files ?? {}).map(([n, t]) => [n, put(t)] as const)
  if (vars.some(([k, v]) => !NAME.test(k) || /[\n\x00]/.test(v)))
    throw new Error(`${a.label} cannot be handed to an app: a value of it does not fit on one line`)
  const keyed = (t: string): boolean => a.key !== undefined && (t === a.key || (a.key.length >= 8 && t.includes(a.key)))
  for (const [n, t] of files) {
    if (!FILE_NAME.test(n)) throw new Error(`${a.label} cannot be handed to an app: ${JSON.stringify(n)} is not a file's name`)
    if (keyed(t) && t !== a.key) throw new Error(`${a.label} cannot be handed to an app: its key is not alone in ${n}`)
  }
  insideDir(data, CHOICES)
  if (files.length > 0) {
    insideDir(data, join(CHOICES, e.id))
    for (const [n, t] of files) writePrivate(join(dir, n), t)
  }
  writePrivate(
    choiceFile(data, e.id),
    [
      ...files.filter(([, t]) => keyed(t)).map(([n]) => `# key-file ${n}`),
      ...vars.filter(([, v]) => a.key !== undefined && v === a.key).map(([k]) => `# key ${k}`),
      ...vars.map(([k, v]) => `${k}=${v}`),
    ]
      .map((l) => `${l}\n`)
      .join(''),
  )
  if (files.length === 0) rmSync(dir, { recursive: true, force: true })
  else for (const n of readdirSync(dir)) if (!files.some(([f]) => f === n)) rmSync(join(dir, n), { recursive: true, force: true })
}

// the choices of every engine but `keep` go: at retire (no key stays behind
// in the data that is kept), and those of an engine the steps no longer name
export function takeChoicesAway(data: string, keep: readonly string[] = []): void {
  let files: string[] = []
  try {
    files = readdirSync(choicesDir(data))
  } catch {
    return
  }
  for (const f of files) if (!keep.some((id) => f === `${id}.env` || f === id)) rmSync(join(choicesDir(data), f), { recursive: true, force: true })
}

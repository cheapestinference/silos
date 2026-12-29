// harnesses/codex/launch — what one Silos launch puts on a Codex command
// line, for the console and for a chat turn alike. Everything rides as `-c`
// config values (Codex's `--help`: «-c, --config <key=value> … parsed as
// TOML») and flags: nothing is written in the operator's `$CODEX_HOME`, and
// no key ever travels in argv.
//
//   permissions   a profile named `silos` (fence.ts): the workspace
//                 writable, the fence's paths closed, the network on — an
//                 agent reaches Silos' API on loopback and the web. `plan`
//                 is the same profile over `:read-only`. An unfenced agent
//                 in `bypassPermissions` runs on Codex's own
//                 `:danger-full-access`.
//   provider      a gateway Silos holds (Settings › Providers) becomes a
//                 Codex provider of this one launch, `model_providers.silos`:
//                 the gateway's OpenAI root (`<root>/v1`, the root its
//                 model list is read from — provider-models.ts) spoken as
//                 the Responses API, its key in the env alone
//                 (SILOS_PROVIDER_KEY). Or `model_provider = "<id>"`: a
//                 provider the operator's own config.toml defines (or
//                 Codex's built-in `openai`), whose key Codex reads from the
//                 env var that config names.
//   instructions  `developer_instructions`: Silos' briefing and the role
//                 (verified: it lands as a developer message of the session).

import { existsSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { ResolvedProvider } from '../../providers-store.js'
import { modelsUrlFor } from '../../provider-models.js'
import type { FenceOverlay } from '../../territory.js'
import { codexFence } from './fence.js'

/** Linux refuses one argv string over 128 KiB (MAX_ARG_STRLEN). */
export const MAX_ARG_BYTES = 128 * 1024 - 1
export const PROFILE = 'silos'

/** A TOML basic string. JSON's escapes are TOML's; DEL is the one control
 *  character JSON leaves raw and TOML refuses. */
export const toml = (s: string): string => JSON.stringify(s).replace(/\u007f/g, '\\u007F')

function arg(key: string, value: string): string[] {
  const a = `${key}=${value}`
  if (Buffer.byteLength(a) > MAX_ARG_BYTES)
    throw new Error(`the launch's ${key} is too long for one argument (${Buffer.byteLength(a)} bytes) — Codex cannot be started with it`)
  return ['-c', a]
}

export interface CodexPermissionsInput {
  fence: FenceOverlay | null
  cwd: string
  home: string
  permissionMode?: string
  /** folders the agent writes besides its workspace (its Silos state) */
  writable?: string[]
}

/** The permission profile of a launch, as `-c` arguments. */
export function codexPermissionArgs(input: CodexPermissionsInput): string[] {
  if (!input.fence && input.permissionMode === 'bypassPermissions') return arg('default_permissions', toml(':danger-full-access'))
  const base = input.permissionMode === 'plan' ? ':read-only' : ':workspace'
  const filesystem: Record<string, string> = {}
  if (base === ':workspace') {
    for (const d of input.writable ?? []) if (d.startsWith('/')) filesystem[d.replace(/\/+$/, '') || '/'] = 'write'
    for (const d of input.fence?.permissions.additionalDirectories ?? []) if (d.startsWith('/')) filesystem[d.replace(/\/+$/, '') || '/'] = 'write'
  }
  // the fence last: a closed path stays closed whatever was opened above
  if (input.fence) Object.assign(filesystem, codexFence(input.fence, { worktree: input.cwd, home: input.home, writable: input.writable ?? [] }).filesystem)
  const fs = Object.entries(filesystem)
    .map(([p, a]) => `${toml(p)}=${toml(a)}`)
    .join(',')
  return [
    ...arg('default_permissions', toml(PROFILE)),
    ...arg(`permissions.${PROFILE}`, `{extends=${toml(base)},network={enabled=true}${fs ? `,filesystem={${fs}}` : ''}}`),
  ]
}

/** The name of the Codex provider a Silos gateway becomes, and the env var
 *  its key travels in. */
export const SILOS_PROVIDER = 'silos'
export const PROVIDER_KEY_ENV = 'SILOS_PROVIDER_KEY'

/** The gateway's OpenAI root: where its model list lives, minus `/models`. */
export const responsesBaseFor = (baseUrl: string): string => modelsUrlFor(baseUrl).replace(/\/models$/, '')

/** The provider and model of a launch, and what its env must add. A
 *  gateway Silos holds runs as a provider of this launch alone; a provider
 *  of Codex's own config by its name; no provider = Codex's own login. Any
 *  other kind fails the launch — it never falls back to the operator's
 *  login. A gateway with no model picked runs on the first one it lists. */
export function codexProviderLaunch(p: ResolvedProvider | null, model: string | null): { args: string[]; env: Record<string, string> } {
  // one argument: a model id is never read as an option of its own
  const modelArg = (m: string | null | undefined): string[] => (m ? [`--model=${m}`] : [])
  if (!p) return { args: modelArg(model), env: {} }
  if (p.kind === 'anthropic-compatible') {
    if (p.apiKey === '') throw new Error(`provider ${p.label} has no key — paste it again in Settings › Accounts & providers`)
    return {
      args: [
        ...arg(
          `model_providers.${SILOS_PROVIDER}`,
          `{name=${toml(p.label)},base_url=${toml(responsesBaseFor(p.baseUrl))},env_key=${toml(PROVIDER_KEY_ENV)},wire_api="responses"}`,
        ),
        ...arg('model_provider', toml(SILOS_PROVIDER)),
        ...modelArg(model ?? p.models?.[0]),
      ],
      env: { [PROVIDER_KEY_ENV]: p.apiKey },
    }
  }
  if (p.kind !== 'harness-native') throw new Error(`provider ${p.label} cannot run Codex`)
  return { args: [...(p.providerId !== '' ? arg('model_provider', toml(p.providerId)) : []), ...modelArg(model)], env: {} }
}

// What a console's SessionStart hook runs: it writes the birth marker
// (births-store.ts) of a session born in a Silos console — the id Codex
// minted, and the console key it was launched in. Only a new session
// (`source: startup`): a resumed one is already known. `wx`: the first
// birth wins. It prints nothing (a SessionStart hook's stdout becomes a
// message of the session) and never fails the session.
const BIRTH_HOOK =
  'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const i=JSON.parse(s),e=process.env,fs=require("fs"),p=require("path");' +
  'if(i.source!=="startup"||!e.SILOS_AGENT_STATE||!e.SILOS_AGENT_ID||!e.SILOS_CONSOLE_KEY||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(i.session_id))return;' +
  'const id="codex_"+i.session_id,d=p.join(e.SILOS_AGENT_STATE,"births");fs.mkdirSync(d,{recursive:true});' +
  'fs.writeFileSync(p.join(d,id+".json"),JSON.stringify({sessionId:id,agentId:e.SILOS_AGENT_ID,parent:null,cwd:typeof i.cwd==="string"?i.cwd:null,source:"startup",harness:"codex",consoleKey:e.SILOS_CONSOLE_KEY,at:new Date().toISOString()}),{flag:"wx"})}catch{}})'

const shQuote = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`

const real = (p: string): string => {
  try {
    return realpathSync(p)
  } catch {
    return p
  }
}

/** The folders from `cwd` up that hold a `.codex` of their own (a project's
 *  config and hooks) — never Codex's home itself. Walked along the path as
 *  given AND along its real one, each folder under both names: Codex may
 *  know a folder reached through a link by either. */
export function projectLayers(cwd: string, codexHomeDir: string): string[] {
  const home = real(codexHomeDir)
  const out = new Set<string>()
  for (const start of new Set([cwd.replace(/\/+$/, '') || '/', real(cwd)])) {
    for (let d = start; ; d = dirname(d)) {
      const layer = join(d, '.codex')
      if (existsSync(layer) && real(layer) !== home) {
        out.add(d)
        out.add(real(d))
      }
      if (d === dirname(d)) break
    }
  }
  return [...out]
}

/** A console's birth report: Codex's documented SessionStart hook, given
 *  to this launch alone (nothing is written in `$CODEX_HOME`). Silos is the
 *  hook's author, so the launch runs it without Codex's per-hook review —
 *  and that flag covers every hook the launch loads. So no project layer
 *  loads with it: each folder above that holds a `.codex` is declared
 *  untrusted for this launch (verified 0.180.0: a trusted repo's
 *  `.codex/hooks.json` otherwise runs unreviewed, outside the sandbox; with
 *  the declaration it does not, and Codex says so once on screen —
 *  «Open restricted»). The operator's own `$CODEX_HOME` hooks are theirs. */
export function codexBirthHookArgs(cwd: string, codexHomeDir: string, node: string = process.execPath): string[] {
  const command = `${shQuote(node)} -e ${shQuote(BIRTH_HOOK)}`
  const layers = projectLayers(cwd, codexHomeDir)
  return [
    '--dangerously-bypass-hook-trust',
    ...arg('hooks.SessionStart', `[{hooks=[{type="command",command=${toml(command)}}]}]`),
    ...(layers.length > 0 ? arg('projects', `{${layers.map((d) => `${toml(d)}={trust_level="untrusted"}`).join(',')}}`) : []),
  ]
}

/** Silos' text for the model, as Codex's developer instructions. */
export function codexInstructionArgs(text: string): string[] {
  return text === '' ? [] : arg('developer_instructions', toml(text))
}

// harnesses/codex — Codex (OpenAI's coding agent, npm `@openai/codex`)
// described through the harness contract. Verified against codex-cli 0.180.0.
//
// - Sessions are Codex's own rollout files (reader.ts, map.ts), read and
//   never written; every one is known to Silos as `codex_…`.
// - A chat turn is one `codex exec --json` child (headless.ts). Codex mints
//   the session's id; Silos learns it from the turn's first record.
// - The agent's territory fence is a Codex permission profile (fence.ts,
//   launch.ts): Codex's own sandbox closes the fenced paths to every
//   command the model runs, reads included.
// - An agent runs on a gateway Silos holds (launch.ts: a provider of that
//   launch alone, its key in the env), on a provider the operator's own
//   Codex config names, or on Codex's own login.
// - The console is Codex's TUI. Codex takes no session id at birth, so a
//   console is born under a Silos key and its SessionStart hook reports the
//   id it got at the first prompt (launch.ts codexBirthHookArgs); the
//   registrar seals it (console-registrar.ts). A resume names the id.

import { homedir } from 'node:os'
import { mungePath } from '../../agent-registry.js'
import { ConsoleRegistrar, pinModelInto, pinProviderInto } from '../../console-registrar.js'
import type { EngineHosts, Harness, HarnessBootContext, HarnessRuntime, LaunchSpec } from '../contract.js'
import { codexExtraDenies, codexFencePermission } from './fence.js'
import { CodexHeadless, codexEngine, type CodexHeadlessOptions } from './headless.js'
import { codexBirthHookArgs, codexInstructionArgs, codexPermissionArgs, codexProviderLaunch } from './launch.js'
import { codexServerHooks, type CodexServerOptions } from './server-hooks.js'
import { ID_PREFIX, threadIdOf } from './map.js'
import { codexBin, codexHome, codexInstallDirs, codexSecretFiles, codexSessionsDir } from './paths.js'
import { CODEX_HARNESS_ID, CodexReader } from './reader.js'

// what the launch needs from the runtime: the server's home (the fence's own denies)
let runtime: { home: string } | null = null

function bootCodex(ctx: HarnessBootContext): HarnessRuntime {
  const reader = new CodexReader({ sessionsDir: codexSessionsDir(ctx.home), dataDir: ctx.dataDir })
  runtime = { home: ctx.home }
  const headlessOptions: CodexHeadlessOptions = { home: ctx.home }
  let registrar: ConsoleRegistrar | undefined
  return {
    reader,
    headlessOptions,
    beforeServer: (s) => {
      // a console's session id is Codex's to mint: its SessionStart hook
      // reports it in a birth marker and the registrar seals it — swept when
      // the reader sees a new session, and every 5 s while a console is live
      // (the marker lands with the first prompt, the rollout a moment later)
      const r = new ConsoleRegistrar({
        harness: CODEX_HARNESS_ID,
        births: s.births,
        native: s.native,
        terminals: s.terminals,
        mungePath,
        // every agent's sessions share one tree, and a marker is the agent's
        // own word: a session is that console's only where the reader lists
        // it in the folder SILOS launched the claimed console in (its record)
        agentOfDb: codexConsoleOwner({ cwdOf: (id) => reader.cwdOf(id), launchedIn: (key) => s.terminals.consoleRecord(key)?.cwd ?? null }),
        bornAtMs: (id) => threadBornAtMs(id),
        pinProvider: pinProviderInto(s.convPrefs),
        pinModel: pinModelInto(s.convPrefs),
      })
      registrar = r
      const sweepQuietly = (): void => {
        r.sweep().catch((err: unknown) => console.warn('codex registrar: sweep failed —', err instanceof Error ? err.message : err))
      }
      reader.watch((_ref, kind) => {
        if (kind === 'created') sweepQuietly()
      })
      let ticking = false
      const timer = setInterval(() => {
        if (ticking) return
        ticking = true
        void s.terminals
          .listConsoles()
          .then((c) => (c.length > 0 ? r.sweep() : 0))
          .catch(() => 0)
          .finally(() => {
            ticking = false
          })
      }, 5_000)
      timer.unref()
      const serverOptions: CodexServerOptions = { registrar: r }
      return {
        serverOptions,
        stop: () => {
          clearInterval(timer)
        },
      }
    },
    onIndexReady: () => {
      // consoles that outlived the last server: key ↔ id and launch agents, from the console records
      registrar?.rehydrate().catch((err: unknown) => console.warn('codex registrar: rehydrate failed —', err instanceof Error ? err.message : err))
    },
  }
}

/** Whose a session reported from a console is: the marker's agent, only
 *  when the session lives in the folder Silos launched that console in.
 *  null (not there, another folder, a console Silos has no folder for): the
 *  registrar waits and never seals. What the marker says of its own cwd is
 *  not read. */
export function codexConsoleOwner(deps: {
  cwdOf(id: string): string | null
  launchedIn(key: string): string | null
}): (id: string, marker: { agentId: string; consoleKey?: string | null }) => string | null {
  return (id, marker) => {
    const launchedIn = marker.consoleKey ? deps.launchedIn(marker.consoleKey) : null
    const cwd = deps.cwdOf(id)
    return launchedIn !== null && cwd !== null && cwd === launchedIn ? marker.agentId : null
  }
}

/** When Codex minted a thread id, read off the id itself: a UUIDv7 opens
 *  with its Unix time in milliseconds. null for any other shape. */
export function threadBornAtMs(silosId: string): number | null {
  const m = /^([0-9a-f]{8})-([0-9a-f]{4})-7[0-9a-f]{3}-/i.exec(silosId.startsWith(ID_PREFIX) ? silosId.slice(ID_PREFIX.length) : silosId)
  return m ? parseInt(`${m[1]}${m[2]}`, 16) : null
}

// The hosts Codex itself calls with its own login: OpenAI's API and the
// ChatGPT sign-in. A provider of the operator's config is theirs to add.
const CODEX_ENGINE_HOSTS: EngineHosts = {
  source: 'https://developers.openai.com/codex',
  hosts: [
    { host: 'api.openai.com', reason: 'its model API' },
    { host: 'chatgpt.com', reason: 'its ChatGPT-plan login and models' },
    { host: 'auth.openai.com', reason: 'its sign-in' },
  ],
}

export const codex: Harness = {
  id: CODEX_HARNESS_ID,
  label: 'Codex',
  /** Silos knows every Codex session as `codex_…` (map.ts silosIdOf). */
  ownsId: (id: string): boolean => id.startsWith(ID_PREFIX),
  fencePermission: (fence, opts) => codexFencePermission(fence, { worktree: opts.worktree, home: opts.home }),
  // its saved login: every agent's fence denies it
  secretFiles: (home) => codexSecretFiles(home),
  extraDenies: (folder, home) => codexExtraDenies(folder, home),
  ownDirs: (home) => [codexHome(home)],
  // its instructions load from every folder above the working directory,
  // down from the project root; `.codex/` holds a project's config and hooks
  loadedFromAbove: (dir) => {
    const d = dir.replace(/\/+$/, '') || '/'
    return [`${d}/AGENTS.override.md`, `${d}/AGENTS.md`, `${d}/.codex/**`]
  },
  // every session of every folder lives in one dated tree: there is no
  // per-project folder to close to the agents of other projects
  projectStores: (_folder, { home }) => {
    const dir = codexSessionsDir(home)
    return [
      {
        path: dir,
        deny: [dir, `${dir}/**`],
        partly: 'Codex keeps every folder’s sessions in one tree, so it is closed whole: an agent cannot read another conversation’s file, its own included.',
      },
    ]
  },
  traits: {
    deletion: 'hide',
    // the console and a chat turn write the same rollout
    handover: true,
    consolePinsModel: false,
    agentStateDirs: [],
  },
  // a gateway Silos holds, a provider the operator's own config.toml names,
  // or Codex's own login
  providers: { kinds: ['anthropic-compatible', 'harness-native'] },
  ui: {
    contextPercent: false,
    models: 'none',
    ownLogin: true,
    territoryFenced: true,
    territoryNote:
      'Codex’s own sandbox closes these paths to every command the agent runs. It knows paths, not commands: the fence’s command rules are not applied.',
    settingsAbout:
      'A fourth engine agents can run on: on a gateway kept here that serves the Responses API, on a provider your Codex config.toml names, or on Codex’s own login.',
    loginImport: null,
    providerExport: null,
    consoleColours: false,
    consoleColoursHint: null,
    providersAbout: 'One of the model_providers of your Codex config.toml (or “openai”). A gateway kept above needs none: Codex reaches it at its /v1 root.',
    providerIdPlaceholder: 'openai',
    loginCommand: 'codex login',
  },
  binary: { command: codexBin, installDirs: codexInstallDirs },
  engineHosts: CODEX_ENGINE_HOSTS,
  boot: bootCodex,
  // `codex exec --json` (headless.ts), only when the root hands its runtime options
  headless: (ctx) => (ctx.options ? codexEngine(new CodexHeadless(ctx.deps, ctx.hooks, ctx.options as CodexHeadlessOptions), ctx.hooks) : null),
  caps: {
    compaction: true,
    subagents: false,
    skills: true,
    thinking: true,
    costFromHarness: false,
    permissionsAsEvents: false,
    sendToConsole: false,
    outputStyles: false,
    agentAutoMemory: false,
  },
  server: (ctx) => codexServerHooks(ctx, codex),
  console: {
    // Codex mints the id; its SessionStart hook reports it (see the header)
    idDiscovery: 'reported-by-plugin',
    // its TUI takes keys that arrive together as a paste (verified 0.180.0:
    // text and Enter in one burst leave the text unsent in the composer)
    submitDelayMs: 400,
    // «Folder access … Open restricted»: Codex's notice for a folder whose
    // own `.codex` this launch leaves out (launch.ts codexBirthHookArgs)
    dialogOnScreen: (screen) => (/Folder access/.test(screen) && /Open restricted/.test(screen) ? 'trust' : null),
    command(spec: LaunchSpec): string[] {
      const home = runtime?.home ?? homedir()
      return [
        codexBin(),
        ...(spec.resumeId ? ['resume', threadIdOf(spec.resumeId)] : []),
        ...codexPermissionArgs({
          fence: spec.fence,
          cwd: spec.cwd,
          home,
          ...(spec.permissionMode ? { permissionMode: spec.permissionMode } : {}),
          // its Silos state folder: notes, and the birth marker its hook writes
          ...(spec.env.SILOS_AGENT_STATE ? { writable: [spec.env.SILOS_AGENT_STATE] } : {}),
        }),
        ...codexProviderLaunch(spec.provider, spec.model ?? null).args,
        ...codexInstructionArgs(spec.append ?? ''),
        ...codexBirthHookArgs(spec.cwd, codexHome(home)),
      ]
    },
    env(spec: LaunchSpec): Record<string, string> {
      return {
        ...spec.env,
        TERM: 'xterm-256color',
        COLORTERM: 'truecolor',
        // the key the birth hook reports its session under
        SILOS_CONSOLE_KEY: spec.key,
        // the gateway's key, in the env alone
        ...codexProviderLaunch(spec.provider, spec.model ?? null).env,
      }
    },
  },
}

/** Codex's home, for the Settings row and tests. */
export { codexHome }

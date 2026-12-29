// harnesses/pi-coding-agent — Pi (pi.dev, npm `@earendil-works/pi-coding-agent`)
// described through the harness contract. Verified against Pi 1.11.0.
//
// - Sessions are Pi's own JSONL files (reader.ts, map.ts), read and never
//   written; every one is known to Silos as `pi_…`.
// - The console is Pi's TUI in Silos' tmux. Silos chooses a new session's id
//   (`--session-id pi_<uuid>`: Pi creates it under that id and names the
//   file after it); a resume names the session's file (`--session <file>`),
//   so a session started by hand resumes too.
// - Pi has no permission system. The agent's territory fence is enforced by
//   Silos' extension (extension.ts, `-e`), which blocks a tool call from
//   Pi's `tool_call` event; a fenced launch adds `--no-approve`, so the
//   project's own `.pi/` extensions — which could answer first — never load.
// - An agent runs on a provider Silos holds (a gateway or a key for one of
//   Pi's own providers: provider.ts, registered by the extension, nothing
//   written in `~/.pi/agent`) or on the operator's own Pi logins; the model
//   is picked from what that provider reaches (models.ts: `pi
//   --list-models`, once on Pi's own login and once per key Silos holds)
//   and travels as `--model`, Pi's `provider/id` pattern.
//
// - A chat turn is one `pi --mode json` child (headless.ts), on the same
//   session, extension and fence as the console; a live console is closed
//   before a chat turn writes its session (traits.handover).
//
// - The console is told what a chat turn is: Silos' briefing, the agent's
//   inbox and its role, built by the neutral console open (console-open.ts)
//   and handed to Pi as `--append-system-prompt`.

import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { EngineHosts, Harness, HarnessBootContext, HarnessRuntime, HarnessServerHooks, LaunchSpec, ServerHookContext } from '../contract.js'
import { piExtraDenies, piFence, piFencePermission } from './fence.js'
import { PiHeadless, piEngine, type PiHeadlessOptions } from './headless.js'
import { ID_PREFIX } from './map.js'
import { fetchPiModels, piListRun, piModelsFor } from './models.js'
import { piAgentDir, piOwnLoginEmpty, piBin, piExtensionPath, piInstallDirs, piSecretFiles, piSessionsDir } from './paths.js'
import { piProviderEnv, piProviderLaunch } from './provider.js'
import { PI_HARNESS_ID, PiReader } from './reader.js'
import { reportFile, reportedSession } from './session-report.js'

// what the launch needs from the runtime: the reader (a resume names the
// session's file), the server's home (the fence's own denies) and data dir
// (where a console reports its session)
let runtime: { reader: PiReader; home: string; dataDir: string } | null = null

function bootPi(ctx: HarnessBootContext): HarnessRuntime {
  const reader = new PiReader({ sessionsDir: piSessionsDir(ctx.home), dataDir: ctx.dataDir })
  runtime = { reader, home: ctx.home, dataDir: ctx.dataDir }
  const headlessOptions: PiHeadlessOptions = { home: ctx.home, fileOf: (id) => reader.fileOf(id) }
  return {
    reader,
    headlessOptions,
    // `pi --list-models` when cache/models-pi.json is missing, and on a refresh (model-catalog.ts)
    ...(ctx.modelCatalog ? { modelFetcher: () => fetchPiModels(piListRun(piBin), ctx.providers?.() ?? [], piExtensionPath()) } : {}),
  }
}

function piServerHooks(ctx: ServerHookContext): HarnessServerHooks {
  const { providers, registry } = ctx.deps
  return {
    // what one provider, or one agent's provider and fallbacks, reaches
    narrowModels: (view, { agentId, provider }) => {
      if (!providers) return view
      if (provider) {
        const p = providers.resolve(provider)
        if (!p) return { code: 400, body: { error: `unknown provider: ${provider}` } }
        return piModelsFor(view, p)
      }
      if (agentId) {
        const agent = registry.get(agentId)
        if (!agent) return { code: 404, body: { error: 'agent not found' } }
        const seen = new Set<string>()
        const models = [agent.provider, ...(agent.fallback ?? [])]
          .flatMap((id) => piModelsFor(view, providers.resolve(id)).models)
          .filter((m) => !seen.has(m.value) && seen.add(m.value))
        return { ...view, models }
      }
      return view
    },
  }
}

// The hosts Pi itself calls (its docs, environment-variables.md: the
// latest-version check and the model catalogue refresh, both on pi.dev;
// PI_OFFLINE=1 stops them). The provider an agent runs on is the owner's to add.
const PI_ENGINE_HOSTS: EngineHosts = {
  source: 'https://docs.earendil.com/pi',
  hosts: [
    { host: 'pi.dev', reason: 'its version check and model catalogue' },
    { host: '*.pi.dev', reason: 'its own services' },
  ],
}

export const piCodingAgent: Harness = {
  id: PI_HARNESS_ID,
  label: 'Pi',
  /** Silos knows every Pi session as `pi_…` (map.ts silosIdOf). */
  ownsId: (id: string): boolean => id.startsWith(ID_PREFIX),
  fencePermission: (fence, opts) => piFencePermission(fence, { worktree: opts.worktree, home: opts.home }),
  // its saved keys and OAuth credentials: every agent's fence denies them
  secretFiles: (home) => piSecretFiles(home),
  extraDenies: (folder, home) => piExtraDenies(folder, home),
  ownDirs: (home) => [join(home, '.pi')],
  // its context files load from every folder above the working directory
  // (Pi's docs, configuration.md); `.pi/` and `.agents/skills` above it too
  loadedFromAbove: (dir) => {
    const d = dir.replace(/\/+$/, '') || '/'
    return [`${d}/AGENTS.override.md`, `${d}/AGENTS.md`, `${d}/AGENTS.MD`, `${d}/CLAUDE.md`, `${d}/CLAUDE.MD`, `${d}/.pi/**`, `${d}/.agents/skills/**`]
  },
  // one sessions folder per working directory: `--<cwd with / as ->--`
  projectStores: (folder, { home }) => {
    const dir = join(piSessionsDir(home), `--${folder.replace(/^[/\\]/, '').replace(/[/\\:]/g, '-')}--`)
    return [{ path: dir, deny: [dir, `${dir}/**`] }]
  },
  traits: {
    deletion: 'hide',
    // the console and a chat turn write the same session file
    handover: true,
    consolePinsModel: false,
    agentStateDirs: [],
  },
  // a gateway or a key Silos holds (provider.ts), or Pi's own logins
  // (`/login`, auth.json) and its models.json
  providers: { kinds: ['anthropic-compatible', 'harness-provider', 'harness-native'] },
  ownLoginEmpty: () => (runtime ? piOwnLoginEmpty(runtime.home) : false),
  ui: {
    contextPercent: false,
    models: 'provider-model',
    ownLogin: true,
    territoryFenced: true,
    territoryNote:
      'Pi has no permission system of its own: Silos’ extension refuses the fenced reads, writes and commands, and a fenced agent runs without the project’s own .pi/ extensions.',
    settingsAbout: 'A third engine agents can run on: on a gateway or a key kept here, or on Pi’s own logins (/login inside a Pi console).',
    loginImport: null,
    providerExport: null,
    consoleColours: false,
    consoleColoursHint: null,
    loginCommand: 'pi auth login',
  },
  binary: { command: piBin, installDirs: piInstallDirs },
  engineHosts: PI_ENGINE_HOSTS,
  boot: bootPi,
  models: { file: 'cache/models-pi.json', label: 'pi --list-models' },
  server: piServerHooks,
  // `pi --mode json` (headless.ts), only when the root hands its runtime options
  headless: (ctx) => (ctx.options ? piEngine(new PiHeadless(ctx.deps, ctx.hooks, ctx.options as PiHeadlessOptions), ctx.hooks) : null),
  caps: {
    compaction: true,
    subagents: false,
    skills: true,
    thinking: true,
    costFromHarness: true,
    permissionsAsEvents: false,
    sendToConsole: false,
    outputStyles: false,
    agentAutoMemory: false,
  },
  console: {
    idDiscovery: 'silos-chosen',
    newSessionId: () => `${ID_PREFIX}${randomUUID()}`,
    sessionNow: (rec) => (runtime ? reportedSession(runtime.dataDir, rec.key, rec.createdMs) : null),
    command(spec: LaunchSpec): string[] {
      const file = spec.resumeId ? (runtime?.reader.fileOf(spec.resumeId) ?? null) : null
      // a resume whose file the reader has not listed yet is one Silos just
      // started: Pi finds it by the id it was born with
      const session = file ? ['--session', file] : ['--session-id', spec.resumeId ?? spec.key]
      const { model } = piProviderLaunch(spec.provider, spec.model ?? null)
      return [
        piBin(),
        ...session,
        '--extension',
        piExtensionPath(),
        ...(spec.fence ? ['--no-approve'] : []),
        ...(spec.append ? ['--append-system-prompt', spec.append] : []),
        ...(model ? ['--model', model] : []),
      ]
    },
    env(spec: LaunchSpec): Record<string, string> {
      const home = runtime?.home ?? homedir()
      const report = runtime ? reportFile(runtime.dataDir, spec.key) : null
      return {
        ...spec.env,
        TERM: 'xterm-256color',
        COLORTERM: 'truecolor',
        ...(spec.fence ? { SILOS_PI_FENCE: JSON.stringify(piFence(spec.fence, { worktree: spec.cwd, home })) } : {}),
        // where the extension says which session this console is on
        ...(report ? { SILOS_PI_SESSION_REPORT: report } : {}),
        // the provider the console runs on (provider.ts): its key in the env alone
        ...piProviderEnv(piProviderLaunch(spec.provider, spec.model ?? null)),
      }
    },
  },
}

/** Pi's agent directory, for the Settings row and tests. */
export { piAgentDir }

// console-open.ts — the neutral console open of POST /api/console, for a
// harness that brings no openSession / openNew hook of its own
// (Harness.server). It serves only a console whose session id Silos
// chooses (console.idDiscovery 'silos-chosen'): the key IS the session id,
// so a new conversation is born under a fresh UUID and a resume reuses the
// id. A harness whose console reports its id later ('reported-by-plugin')
// needs its own hooks to be opened; they can build the launch with
// consoleRunsOn / consoleSpecFor / launchConsole below and seal the id with
// console-registrar.ts.
//
// The launch goes through the contract only: a LaunchSpec, then
// h.console.command(spec) / h.console.env(spec) into TerminalService.
// Today's two engines both bring their own hooks, so this path serves only
// a future engine (docs/harnesses.md).

import { randomUUID } from 'node:crypto'
import type { Agent, SessionMeta } from './types.js'
import type { ConsoleOpenInput, Harness, LaunchSpec, RouteResult, ServerHookContext } from './harnesses/contract.js'
import { harnessForId, harnessOf } from './harnesses/registry.js'
import { silosBriefing } from './harnesses/briefing.js'
import { mungePath } from './agent-registry.js'
import { ensureRolePluginManifest, rolePluginFor } from './role-plugin.js'
import { agentProcessEnv } from './agent-env.js'
import { modelToLaunch, pickOf, type RunsOn } from './runs-on.js'

/** The key of the console a session was BORN in — what the client matches its
 *  open new console against (SessionView.consoleKey), one rule for every
 *  engine: the key its reported id is bound to, or, where Silos chooses the
 *  id, the first session of its thread (key and id are one; a `/clear` typed
 *  in that console keeps the key). undefined: no console known for it — an
 *  engine that reports its ids has not reported this one, or its console is
 *  gone. */
export function bornInConsole(
  h: Pick<Harness, 'console'>,
  id: string,
  o: { keyOfNativeId: (id: string) => string | null; threadFirstId: () => string },
): string | undefined {
  return o.keyOfNativeId(id) ?? (h.console.idDiscovery === 'silos-chosen' ? o.threadFirstId() : undefined)
}

const noConsole = (h: Harness): RouteResult => ({ code: 400, body: { error: `${h.label} has no console in Silos yet` } })

// what the console runs on: throws, refusing the open, for a provider with no key or no model of its own
export const consoleRunsOn = (ctx: ServerHookContext, agent: Agent, cwd: string, pinsAt: string, input: ConsoleOpenInput): RunsOn | null => {
  const r = ctx.deps.chat.consoleRunsOn?.(agent.id, cwd, pinsAt, pickOf(input)) ?? null
  if (r) modelToLaunch(r)
  return r
}

// the spec of one launch: the same cascades a built-in console honours
// (provider and model together: pick › pin › agent's own; permission mode), the
// agent's fence, what it is told at start, and its env (agent-env.ts: Vault, agent
// state, SILOS_API, the conversation it serves)
// `pinsAt`: where the conversation's pins live — the resumed id, or a new
// console's key (its picks were pinned there at birth)
export function consoleSpecFor(
  ctx: ServerHookContext,
  h: Harness,
  agent: Agent,
  cwd: string,
  key: string,
  input: ConsoleOpenInput,
  runsOn: RunsOn | null,
  resumeId?: string,
  pinsAt: string | undefined = resumeId,
): LaunchSpec {
  const { chat, vault, agentState, territory, silosApi } = ctx.deps
  // the conversation it serves: a resumed one may run under another key
  const conversation = resumeId ?? key
  const permissionMode = chat.consolePermissionMode?.(cwd, pinsAt)
  const model = runsOn ? modelToLaunch(runsOn) : null
  const outputStyle = h.caps.outputStyles ? chat.consoleOutputStyle?.(agent.id, cwd, pinsAt) : undefined
  // the skills such an engine loads are unknown: none is assumed, so a
  // silo's producer brief is never withheld for a skill it may not have
  const role = chat.systemAppendFor?.(agent.id, [], { sessionId: conversation, cwd }) ?? ''
  const fence = territory?.fenceFor(agent.id) ?? null
  // what Silos keeps for this agent's launches and, resumed, its
  // conversation's thread (loads-scopes.ts)
  const carried = ctx.deps.loadsCarried?.(agent.id, cwd, resumeId) ?? []
  const env = agentProcessEnv({ vault, agentState, silosApi }, agent, cwd, conversation)
  // what the engine is told at start, the same three a chat turn of such an
  // engine gets: Silos' briefing (its recipes carry the bearer only when
  // the launch holds one), the agent's inbox, then its role append
  let brief = ''
  try {
    brief = silosBriefing(ctx.deps.registry.list(), agent.id, { withBearer: 'SILOS_AGENT_TOKEN' in env, has: [], cwd })
  } catch {
    /* the briefing never breaks a launch */
  }
  let inbox = ''
  try {
    inbox = chat.inboxFor?.(agent.id, 'attended') ?? ''
  } catch {
    /* the inbox never breaks a launch */
  }
  const append = [brief, inbox, role].filter((x) => x !== '').join('\n\n')
  // the role's own skills (role-plugin.ts): present only when the role HAS
  // skills; the manifest is ensured at launch, like the launches create the
  // state dir when they write into it
  let stateDir: string | null = null
  try {
    stateDir = agentState?.pathFor(agent.id) ?? null
  } catch {
    /* unsafe id: no role plugin */
  }
  const rolePlugin = rolePluginFor(agent.id, stateDir)
  if (rolePlugin) ensureRolePluginManifest(rolePlugin, agent.id, agent.name)
  return {
    agent,
    cwd,
    key,
    ...(resumeId ? { resumeId } : {}),
    ...(input.theme ? { theme: input.theme } : {}),
    ...(permissionMode ? { permissionMode } : {}),
    ...(append ? { append } : {}),
    fence,
    provider: runsOn?.provider ?? null,
    env,
    ...(model ? { model } : {}),
    ...(outputStyle ? { outputStyle } : {}),
    ...(rolePlugin ? { rolePlugin } : {}),
    ...(carried.length > 0 ? { carried } : {}),
  }
}

/** `picks`: a new console's account and model picks, kept on its record
 *  until its id is known (an engine that reports its ids). */
export function launchConsole(
  ctx: ServerHookContext,
  h: Harness,
  spec: LaunchSpec,
  input: ConsoleOpenInput,
  picks: { providerPick?: string; modelPick?: string } = {},
): Promise<{ key: string; theme: 'light' | 'dark' }> {
  return ctx.helpers.terminals.ensureConsole({
    ...picks,
    cwd: spec.cwd,
    key: spec.key,
    agentId: spec.agent.id,
    command: h.console.command(spec),
    baseEnv: { TERM: 'xterm-256color' },
    extraEnv: h.console.env(spec),
    harness: h.id,
    ...(input.theme ? { theme: input.theme } : {}),
  })
}

/** An existing session: reattach to its live console, else relaunch it
 *  under its own id, in the agent that owns it. While the console under that
 *  id is on another session, this one gets a console under a key of its own. */
export async function genericOpenSession(
  ctx: ServerHookContext,
  h: Harness,
  id: string,
  meta: SessionMeta | undefined,
  input: ConsoleOpenInput,
): Promise<RouteResult> {
  if (h.console.idDiscovery !== 'silos-chosen') return noConsole(h)
  const { terminals, classifyAgentId } = ctx.helpers
  const current = terminals.consoleKeyOf(id)
  const attached = current !== null ? await terminals.reattachConsole(current) : null
  if (attached) return { code: 201, body: attached }
  if (!meta || meta.cwd === null) return { code: 400, body: { error: 'session has no cwd — cannot open console' } }
  const agent = ctx.deps.registry.get(classifyAgentId(meta))
  if (!agent || agent.archived || harnessOf(agent) !== h.id)
    return { code: 400, body: { error: `no ${h.label} agent owns this session — cannot open its console` } }
  input.pinPicks(meta.cwd, id)
  const key = terminals.consoleKeyOf(id) === null ? randomUUID() : id
  const body = await launchConsole(ctx, h, consoleSpecFor(ctx, h, agent, meta.cwd, key, input, consoleRunsOn(ctx, agent, meta.cwd, id, input), id), input)
  if (key !== id) terminals.bindNativeId(key, id)
  return { code: 201, body }
}

/** A new conversation: a console born under a fresh id, which is its key
 *  and its session id; Silos records who gave birth. The agent's waiting
 *  console is REUSED while nothing has been typed into it (still live, its
 *  session not listed yet, still on it, an id of this engine) — one idle process per
 *  agent, the rule both built-in engines' own openNew hooks follow. */
export async function genericOpenNew(ctx: ServerHookContext, h: Harness, agent: Agent & { folder: string }, input: ConsoleOpenInput): Promise<RouteResult> {
  if (h.console.idDiscovery !== 'silos-chosen') return noConsole(h)
  const { terminals, freshConsoles } = ctx.helpers
  const pending = freshConsoles.get(agent.id)
  const untouched = async (id: string): Promise<boolean> =>
    harnessForId(id) === h.id &&
    terminals.consoleKeyOf(id) !== null &&
    !ctx.deps.index.allSessions().some((m) => m.id === id) &&
    (await terminals.hasConsole(id))
  // an id the harness itself claims (HarnessConsole.newSessionId): a bare
  // UUID would route to the fallback once its reader lists the session
  const key = pending && (await untouched(pending)) ? pending : (h.console.newSessionId?.() ?? randomUUID())
  const runsOn = consoleRunsOn(ctx, agent, agent.folder, key, input) // before anything is recorded of it
  freshConsoles.set(agent.id, key)
  ctx.deps.native.register(mungePath(agent.folder), key, { agentId: agent.id, createdAt: new Date().toISOString() })
  input.pinPicks(agent.folder, key)
  return { code: 201, body: await launchConsole(ctx, h, consoleSpecFor(ctx, h, agent, agent.folder, key, input, runsOn, undefined, key), input) }
}

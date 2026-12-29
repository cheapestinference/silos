// harnesses/codex/server-hooks — POST /api/console for a Codex agent.
//
// Codex mints its session ids, so a console is born under a Silos key and
// its SessionStart hook (launch.ts codexBirthHookArgs) reports the id it
// got; the registrar (console-registrar.ts, started in index.ts) seals it.
// The launch itself is the neutral one (console-open.ts): the same
// cascades every console honours and what it is told at start (Silos'
// briefing, the inbox, the role), then console.command / console.env.
//
//   new conversation   a console under a fresh key. The agent's waiting
//                      console is reused while it is bound to no session
//                      (nothing typed into it): one idle process per agent.
//                      The account and model picked ride the console's
//                      record until the seal pins them on the conversation.
//   existing session   its live console is reattached; else `codex resume
//                      <id>` under the id as its key, bound at once (Silos
//                      already knows the id). A console that moved on (a
//                      new conversation started inside it) is not that
//                      session's any more: it opens under a key of its own.
import { randomUUID } from 'node:crypto'
import type { Harness, HarnessServerHooks, RouteResult, ServerHookContext } from '../contract.js'
import type { ConsoleRegistrar } from '../../console-registrar.js'
import { consoleRunsOn, consoleSpecFor, launchConsole } from '../../console-open.js'
import { harnessOf } from '../registry.js'
import { CODEX_HARNESS_ID } from './reader.js'

export interface CodexServerOptions {
  registrar?: Pick<ConsoleRegistrar, 'sweep'>
}

export function codexServerHooks(ctx: ServerHookContext, harness: Harness): HarnessServerHooks {
  const opts = ctx.options as CodexServerOptions | undefined
  const { terminals, freshConsoles, classifyAgentId } = ctx.helpers
  const h = (): Harness => harness
  return {
    // a console typed into a moment ago is sealed before its session is looked up
    beforeOpen: async () => {
      await opts?.registrar?.sweep()
    },

    openSession: async (id, meta, input): Promise<RouteResult> => {
      const movedOn = terminals.consoleKeyOf(id) === null
      const live = terminals.keyOfNativeId(id) ?? (!movedOn && (await terminals.hasConsole(id)) ? id : null)
      const reattached = live ? await terminals.reattachConsole(live) : null
      if (reattached) return { code: 201, body: reattached }
      if (!meta || meta.cwd === null) return { code: 400, body: { error: 'session has no cwd — cannot open console' } }
      const agent = ctx.deps.registry.get(classifyAgentId(meta))
      if (!agent || agent.archived || harnessOf(agent) !== CODEX_HARNESS_ID)
        return { code: 400, body: { error: 'no Codex agent owns this session — cannot open its console' } }
      input.pinPicks(meta.cwd, id)
      const key = movedOn ? randomUUID() : id
      const opened = await launchConsole(
        ctx,
        h(),
        consoleSpecFor(ctx, h(), agent, meta.cwd, key, input, consoleRunsOn(ctx, agent, meta.cwd, id, input), id),
        input,
      )
      terminals.bindNativeId(key, id)
      return { code: 201, body: opened }
    },

    openNew: async (agent, input): Promise<RouteResult> => {
      if (freshConsoles.has(agent.id)) await opts?.registrar?.sweep()
      const waitingKey = freshConsoles.get(agent.id)
      const waiting =
        waitingKey && terminals.nativeIdOf(waitingKey) === null && terminals.consoleAgent(waitingKey) === agent.id
          ? await terminals.reattachConsole(waitingKey)
          : null
      if (waiting && waitingKey) {
        // the account and model picked now are the ones its conversation keeps
        if (input.pick) terminals.setConsoleProviderPick(waitingKey, input.pick)
        if (input.modelPick) terminals.setConsoleModelPick(waitingKey, input.modelPick)
        return { code: 201, body: waiting }
      }
      const key = randomUUID()
      // what it runs on, the picks included: refused here, before anything
      // launches, for a provider with no key or no model of its own
      const spec = consoleSpecFor(ctx, h(), agent, agent.folder, key, input, consoleRunsOn(ctx, agent, agent.folder, key, input), undefined, key)
      const opened = await launchConsole(ctx, h(), spec, input, {
        ...(input.pick ? { providerPick: input.pick } : {}),
        ...(input.modelPick ? { modelPick: input.modelPick } : {}),
      })
      freshConsoles.set(agent.id, opened.key)
      return { code: 201, body: opened }
    },
  }
}

// routes/limits.ts — how much an agent may do without the owner, by place
// (limits-store.ts). The owner's alone: an agent's bearer hears 403 on both.
//
//   GET   /api/limits?agent=&folder=&task=&automation=
//         → { resolved: { <key>: { value, from } }, here: { place, values },
//             wider: { <key>: { value, from } }, class: 'asked' | 'own' | null }
//         `resolved` over the chain the params name (task / automation ›
//         agent › project › global); a task without `folder` reads its
//         project from its key, an agent without one its main folder, an
//         automation without `agent` its own agent.
//         `here`: what the narrowest place named holds itself.
//         `wider`: the same chain without that place — what clearing a
//         value there returns to (the screen says it before the click).
//         `class`: of a task's or an automation's turn (initiative.ts),
//         so the screen names the one cap that turn runs under; null for
//         the wider places, or when the class cannot be read.
//   PATCH /api/limits?agent=&folder= { place, set: { <key>: <value> | null } }
//         → { here: { place, values }, resolved, wider }
//         null follows the wider place; "none" is no limit. The query
//         completes the place's chain as GET's does (a task's agent).
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import {
  LIMIT_DEFAULTS,
  LimitsError,
  OWNER_ONLY,
  RESOLVED_KEYS,
  parsePlace,
  parseSet,
  type Chain,
  type LimitsStore,
  type Place,
  type Resolved,
  type ResolvedKey,
  type WorkClass,
} from '../limits-store.js'
import { initiativeNow, runWorkClass } from '../initiative.js'
import type { Automation } from '../automations-types.js'

export interface LimitsRoutesCtx {
  limits: LimitsStore
  /** an agent's main folder (null: none, or no such agent) */
  folderOfAgent: (agentId: string) => string | null
  /** an automation, for its agent and its class (absent: neither is read) */
  automation?: (id: string) => Pick<Automation, 'id' | 'origin' | 'agentId'> | null
  /** a task's class (absent: the server's Initiative, when it has one) */
  classOfTask?: (key: string) => WorkClass
}

type Query = { agent?: unknown; folder?: unknown; task?: unknown; automation?: unknown }

/** The project folder a plans record key lives in (`folder:<folder>/<plan>/tasks/<id>`), or null. */
export function folderOfTaskKey(key: string): string | null {
  const m = /^folder:(.+)\/[^/]+\/tasks\/[^/]+$/.exec(key)
  return m ? m[1]! : null
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null)

export function limitsRoutes(app: FastifyInstance, ctx: LimitsRoutesCtx): void {
  const ownerOnly = (req: FastifyRequest, reply: FastifyReply): boolean => {
    if (req.agentId === undefined) return true
    void reply.code(403).send({ error: OWNER_ONLY })
    return false
  }
  const chainOf = (q: Query): Chain => {
    const task = str(q.task),
      automation = str(q.automation)
    let agent = str(q.agent)
    if (!agent && automation) {
      try {
        agent = ctx.automation?.(automation)?.agentId ?? null
      } catch {
        agent = null
      }
    }
    const folder = str(q.folder) ?? (task ? folderOfTaskKey(task) : null) ?? (agent ? ctx.folderOfAgent(agent) : null)
    return { task, automation, agent, folder }
  }
  const narrowest = (c: Chain): Place =>
    c.task
      ? { kind: 'task', task: c.task }
      : c.automation
        ? { kind: 'automation', automation: c.automation }
        : c.agent
          ? { kind: 'agent', agent: c.agent }
          : c.folder
            ? { kind: 'project', folder: c.folder }
            : { kind: 'global' }
  /** The chain without its narrowest place: what a cleared value follows. */
  const wider = (c: Chain): Record<ResolvedKey, Resolved> => {
    const p = narrowest(c)
    if (p.kind === 'global') {
      const out = {} as Record<ResolvedKey, Resolved>
      for (const k of RESOLVED_KEYS) out[k] = { value: LIMIT_DEFAULTS[k], from: 'default' }
      return out
    }
    const w: Chain = p.kind === 'task' || p.kind === 'automation' ? { agent: c.agent, folder: c.folder } : p.kind === 'agent' ? { folder: c.folder } : {}
    return ctx.limits.resolveAll(w)
  }
  const classOf = (c: Chain): WorkClass | null => {
    try {
      if (c.task) return ctx.classOfTask ? ctx.classOfTask(c.task) : (initiativeNow()?.classOfTask(c.task) ?? null)
      if (c.automation) {
        const a = ctx.automation?.(c.automation)
        return a ? runWorkClass(a) : null
      }
    } catch {
      /* unread: the screen names both caps */
    }
    return null
  }
  // the place a PATCH names, its chain completed by the query as GET's
  const chainOfPlace = (p: Place, q: Query): Chain => {
    const agent = str(q.agent),
      folder = str(q.folder)
    if (p.kind === 'task') return chainOf({ task: p.task, agent, folder })
    if (p.kind === 'automation') return chainOf({ automation: p.automation, agent, folder })
    if (p.kind === 'agent') return chainOf({ agent: p.agent, folder })
    if (p.kind === 'project') return { folder: p.folder }
    return {}
  }

  app.get<{ Querystring: Query }>('/api/limits', async (req, reply) => {
    if (!ownerOnly(req, reply)) return reply
    const c = chainOf(req.query ?? {})
    const place = narrowest(c)
    return { resolved: ctx.limits.resolveAll(c), here: { place, values: ctx.limits.at(place) }, wider: wider(c), class: classOf(c) }
  })

  app.patch<{ Querystring: Query; Body: { place?: unknown; set?: unknown } | null }>('/api/limits', async (req, reply) => {
    if (!ownerOnly(req, reply)) return reply
    try {
      const place = parsePlace(req.body?.place)
      const set = parseSet(place, req.body?.set)
      const values = ctx.limits.set(place, set)
      const c = chainOfPlace(place, req.query ?? {})
      return { here: { place, values }, resolved: ctx.limits.resolveAll(c), wider: wider(c) }
    } catch (err) {
      if (err instanceof LimitsError) return reply.code(400).send({ error: err.message })
      throw err
    }
  })
}

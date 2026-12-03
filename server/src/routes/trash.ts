// routes/trash.ts — the trash door's routes (silos#t53, trash-door.ts):
//   POST /api/trash                        an agent asks (bearer only; its turn classified)
//   GET  /api/trash/requests/:id           the asker (its own) or the owner: the state, nothing else
//   POST /api/trash/requests/:id/resolve   the owner's sheet: resolves a blind request, measures it
//   GET  /api/trash/files                  the owner's list (Settings › Maintenance › Trashed files)
//   POST /api/trash/files/:id/restore      the owner's Restore
// agent-authz.ts lets a bearer reach only the first two; nothing under
// /api/trash/files is the bearer's.
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { AgentRegistry } from '../agent-registry.js'
import { PROPOSAL_ID } from '../proposals.js'
import { ONLY_AGENT_ERROR, type TrashDoor } from '../trash-door.js'

const ROW_ID = /^\d{8}T\d{6}Z-[0-9a-f]{8}$/

export function trashRoutes(app: FastifyInstance, ctx: { door: TrashDoor; registry: Pick<AgentRegistry, 'get'>; checkInbox: () => void }): void {
  const { door, registry } = ctx
  const nudge = (): void => {
    setImmediate(() => ctx.checkInbox())
  }
  const ownerOnly = (req: FastifyRequest): string | null => (req.agentId !== undefined ? `agent ${req.agentId} may not do this — only the owner can` : null)

  app.post<{ Body: unknown }>('/api/trash', async (req, reply) => {
    if (req.agentId === undefined) return reply.code(403).send({ error: ONLY_AGENT_ERROR })
    const asker = registry.get(req.agentId)
    if (!asker) return reply.code(403).send({ error: 'unknown agent' })
    const a = await door.ask(asker, req.turn, req.body)
    if (a.code === 201 || (a.code === 200 && 'moved' in a.body)) nudge()
    return reply.code(a.code).send(a.body)
  })

  app.get<{ Params: { id: string } }>('/api/trash/requests/:id', async (req, reply) => {
    if (!PROPOSAL_ID.test(req.params.id)) return reply.code(400).send({ error: 'invalid id' })
    const a = door.requestState(req.params.id, req.agentId)
    return reply.code(a.code).send(a.body)
  })

  app.post<{ Params: { id: string } }>('/api/trash/requests/:id/resolve', async (req, reply) => {
    const no = ownerOnly(req)
    if (no) return reply.code(403).send({ error: no })
    if (!PROPOSAL_ID.test(req.params.id)) return reply.code(400).send({ error: 'invalid id' })
    const a = await door.sheet(req.params.id)
    nudge()
    return reply.code(a.code).send(a.body)
  })

  app.get('/api/trash/files', async (req, reply) => {
    const no = ownerOnly(req)
    if (no) return reply.code(403).send({ error: no })
    return { files: door.list() }
  })

  app.post<{ Params: { id: string } }>('/api/trash/files/:id/restore', async (req, reply) => {
    const no = ownerOnly(req)
    if (no) return reply.code(403).send({ error: no })
    if (!ROW_ID.test(req.params.id)) return reply.code(400).send({ error: 'invalid id' })
    const a = await door.restore(req.params.id)
    return reply.code(a.code).send(a.body)
  })
}

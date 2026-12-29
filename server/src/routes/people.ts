// /api/people — who else may sign in to this Silos (people-store.ts). The
// owner and an added person read it; only the owner writes it. An agent does
// neither (agent-authz.ts refuses it before; said here too).
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { PeopleError, type PeopleStore } from '../people-store.js'

export interface PeopleRoutesContext {
  people: PeopleStore
  ownerEmails: () => string[]
  /** remote sign-in (Silos ID) is configured */
  remoteSignIn: boolean
  /** the address a person opens; null when there is none */
  address: string | null
  /** the owner: an owner's email signed in, or the access token */
  isOwner: (req: FastifyRequest) => boolean
  /** an email that may no longer sign in: everything it was handed ends */
  endAccess: (email: string) => void
}

export function peopleRoutes(app: FastifyInstance, ctx: PeopleRoutesContext): void {
  const view = (req: FastifyRequest) => {
    const owners = ctx.ownerEmails()
    return {
      owners,
      people: ctx.people.list().filter((p) => !owners.some((o) => o.toLowerCase() === p.email.toLowerCase())),
      mayManage: ctx.isOwner(req),
      remoteSignIn: ctx.remoteSignIn,
      address: ctx.address,
    }
  }
  const refused = (req: FastifyRequest, reply: FastifyReply): FastifyReply | null =>
    ctx.isOwner(req) ? null : reply.code(403).send({ error: 'only the owner manages who may sign in' })

  app.get('/api/people', async (req, reply) => {
    if (req.agentId !== undefined || req.ownerCredential !== true) return reply.code(403).send({ error: 'who may sign in is not an agent’s to read' })
    return reply.header('cache-control', 'no-store').send(view(req))
  })

  app.post<{ Body: { email?: unknown } | null }>('/api/people', async (req, reply) => {
    const no = refused(req, reply)
    if (no) return no
    if (!ctx.remoteSignIn) return reply.code(409).send({ error: 'remote sign-in is off — nobody else can reach this Silos' })
    if (ctx.ownerEmails().length === 0) return reply.code(409).send({ error: 'nobody owns this Silos yet — claim it first' })
    try {
      ctx.people.add(req.body?.email, ctx.ownerEmails())
    } catch (err) {
      if (err instanceof PeopleError) return reply.code(400).send({ error: err.message })
      throw err
    }
    return reply.code(201).send(view(req))
  })

  app.delete<{ Params: { email: string } }>('/api/people/:email', async (req, reply) => {
    const no = refused(req, reply)
    if (no) return no
    if (!ctx.people.remove(req.params.email)) return reply.code(404).send({ error: 'no such person' })
    ctx.endAccess(req.params.email.trim())
    return view(req)
  })
}

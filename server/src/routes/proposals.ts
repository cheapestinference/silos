// routes/proposals.ts — /api/proposals (replaces
// /api/automations/proposals). An agent proposes for itself, by bearer, from
// inside a turn (the auth hook classified its `turn` into req.turn —
// the `run` it is stamped with comes from there, never from the body); the
// owner reads, accepts and dismisses; the agent may withdraw its own.
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { AgentRegistry } from '../agent-registry.js'
import type { AgentStateStore } from '../agent-state.js'
import { PROPOSALS_PENDING_MAX } from '../limits.js'
import { runOfTurn } from '../live-turns.js'
import type { ProvidersStore } from '../providers-store.js'
import {
  ALREADY_ERROR,
  CHANGED_ERROR,
  COMMAND_REVIEW_ERROR,
  ONCE_PASSED_KEPT,
  ONCE_PASSED_RAN,
  CROSSING_REVIEW_ERROR,
  KIND_ERROR,
  MISSION_REVIEW_ERROR,
  PENDING_MAX_ERROR,
  PROPOSAL_DISMISS_REASON_MAX,
  PROPOSAL_ID,
  PROPOSAL_INPUT_MAX_BYTES,
  SKILL_FOLDER_ERROR,
  inputHashOf,
  isProposalKind,
  missionProposalInput,
  oncePassed,
  proposalReason,
  reviewOnly,
  runsACommand,
  type Proposal,
  type ProposalsStore,
} from '../proposals.js'
import { automationCrossing, proposalView } from '../proposals-view.js'
import { publicUrlRefusal } from '../net-guard.js'
import {
  acceptProposedSkill,
  acceptSkillChange,
  ownSkillFolder,
  readChangeFile,
  readProposedFile,
  readProposedSkill,
  readSkillChange,
} from '../skill-accept.js'
import type { AutomationCreateApi } from './automations.js'
import type { TrashDoor } from '../trash-door.js'

export interface ProposalRoutesCtx {
  proposals: ProposalsStore
  registry: AgentRegistry
  /** the create path of routes/automations.ts — absent: automation proposals
   *  cannot be validated nor accepted (no automations in this server) */
  automationCreate: AutomationCreateApi | null
  agentState?: AgentStateStore
  providers?: ProvidersStore
  // the install's unattended provider — the brake's words follow it
  unattendedProvider?: () => string | null
  territoryOn?: (agentId: string) => boolean
  // how an `http` watch's host resolves (net-guard.ts) — a test's seam
  resolveHost?: (host: string) => Promise<string[]>
  dataDir?: string
  // «which conversation is this session?» (task-threads.ts makeThreadIdOf) —
  // absent: a proposal belongs to the session id it was stamped with
  threadIdOf?: (sessionId: string) => string
  // the trash door (trash-door.ts): a `trash` proposal is accepted through it
  trashDoor?: TrashDoor
  checkInbox: () => void
}

export function proposalRoutes(app: FastifyInstance, ctx: ProposalRoutesCtx): void {
  const { proposals, registry } = ctx
  const viewDeps = {
    registry,
    ...(ctx.providers ? { providers: ctx.providers } : {}),
    ...(ctx.unattendedProvider ? { unattendedProvider: ctx.unattendedProvider } : {}),
    ...(ctx.territoryOn ? { territoryOn: ctx.territoryOn } : {}),
    ...(ctx.agentState ? { agentState: ctx.agentState } : {}),
    ...(ctx.trashDoor ? { trashWords: (p: Proposal) => ctx.trashDoor!.words(p) } : {}),
  }
  const nudge = (): void => {
    setImmediate(() => ctx.checkInbox())
  }
  const ownerOnly = (req: FastifyRequest, what: string): string | null =>
    req.agentId !== undefined ? `agent ${req.agentId} may not ${what} — only the owner can` : null

  // The accept itself — the owner's click and the owner's trust go through
  // this one path (same checks, same stamping); `decidedBy` says which:
  // 'owner' or 'trust' (the agent's trustProposals, set by the owner)
  type Answer = { code: number; body: Record<string, unknown> }
  const answer = (code: number, body: Record<string, unknown>): Answer => ({ code, body })
  const acceptOne = async (p: Proposal, opts: { run: boolean; decidedBy: 'owner' | 'trust' }): Promise<Answer> => {
    const agent = registry.get(p.by)
    if (!agent || agent.archived)
      return answer(409, { error: `${agent?.name ?? p.by} is ${agent ? 'archived' : 'gone'} — there is no agent to accept this for` })
    if (p.kind === 'automation') {
      if (!ctx.automationCreate) return answer(409, { error: 'automations are not available on this server' })
      // the SAME path as the owner's create, stamped with its proposer: not
      // subject to the self-creation limits (the owner is the quota) and no
      // creation of its own
      // a `once` whose moment has passed is born spent: paused, never
      // scheduled (the scheduler would fire it at the next tick, a run
      // nobody chose) — `run: true` is how it runs now
      const passed = oncePassed(p.input)
      const made = ctx.automationCreate.createStamped(p.input, {
        createdBy: p.by,
        origin: 'self',
        acceptedFrom: p.id,
        ...(p.session !== undefined ? { proposedIn: p.session } : {}),
        ...(passed ? { paused: true as const, spent: true as const } : {}),
      })
      if ('error' in made) return answer(made.code, { error: made.error })
      const proposal = proposals.decide(p.id, 'accepted', opts.decidedBy, made.automation.id)
      nudge()
      // «Approve and run»: the owner's «Run now», the same call — accepted
      // either way; a run that cannot start says why next to the 201
      const ran = opts.run ? await ctx.automationCreate.runNow(made.automation.id) : null
      // a secret generated now is the owner's to see, at create
      return answer(201, {
        // named as every automation answer is (routes/automations.ts): the
        // agent is in play, checked above
        automation: { ...made.automation, agentName: agent.name },
        ...(made.generatedSecret ? { generatedSecret: made.generatedSecret } : {}),
        proposal,
        ...(passed ? { oncePassed: ran !== null && 'ok' in ran ? ONCE_PASSED_RAN : ONCE_PASSED_KEPT } : {}),
        ...(ran !== null ? ('ok' in ran ? { run: { started: true } } : { run: { started: false, error: ran.error } }) : {}),
      })
    }
    if (!ctx.agentState || !ctx.dataDir) return answer(409, { error: 'skills cannot be accepted on this server' })
    if (p.input.folder !== undefined) {
      // the folder is still the proposer's own, today
      const folder = ownSkillFolder(agent, p.input.folder)
      if (folder === null) return answer(409, { error: `${String(p.input.folder)} is no longer a folder of ${agent.name}` })
      const changed = acceptSkillChange({
        agentStateDir: ctx.agentState.pathFor(p.by),
        dataDir: ctx.dataDir,
        name: p.input.name,
        folder,
        contentHash: p.contentHash,
        baseHash: p.baseHash,
      })
      if (!changed.ok) return answer(changed.code, { error: changed.error })
      proposals.decide(p.id, 'accepted', opts.decidedBy, changed.skill)
      nudge()
      return answer(200, { skill: changed.skill, folder, loadsAt: 'next conversation' })
    }
    const res = acceptProposedSkill({
      agentStateDir: ctx.agentState.pathFor(p.by),
      dataDir: ctx.dataDir,
      agentId: p.by,
      agentName: agent.name,
      name: p.input.name,
      contentHash: p.contentHash,
    })
    if (!res.ok) return answer(res.code, { error: res.error })
    proposals.decide(p.id, 'accepted', opts.decidedBy, res.skill)
    nudge()
    return answer(200, { skill: res.skill, loadsAt: 'next conversation' })
  }

  // ---- propose (bearer) ------------------------------------------------------
  app.post<{ Body: unknown }>('/api/proposals', async (req, reply) => {
    // an agent proposes; the owner decides — never the other way round
    if (req.agentId === undefined) return reply.code(403).send({ error: 'only an agent proposes — the owner creates it directly' })
    const by = req.agentId
    const b = req.body
    if (typeof b !== 'object' || b === null || Array.isArray(b)) return reply.code(400).send({ error: 'invalid body: { kind, reason, input, turn }' })
    const { kind, reason: rawReason, input } = b as { kind?: unknown; reason?: unknown; input?: unknown }
    if (!isProposalKind(kind)) return reply.code(400).send({ error: KIND_ERROR })
    const r = proposalReason(rawReason)
    if ('error' in r) return reply.code(400).send({ error: r.error })
    if (typeof input !== 'object' || input === null || Array.isArray(input))
      return reply.code(400).send({
        error:
          'input required: the body you would POST to /api/automations, { name } of a skill ({ name, folder } to change one a project has), or { text, never } of your mission',
      })
    if (JSON.stringify(input).length > PROPOSAL_INPUT_MAX_BYTES)
      return reply.code(400).send({ error: `input too large (over ${PROPOSAL_INPUT_MAX_BYTES} bytes)` })
    let stored: Record<string, unknown>
    let contentHash: string | undefined
    let baseHash: string | undefined
    let crosses: string[] = []
    if (kind === 'automation') {
      // an agent proposes only for itself
      const bodyAgent = (input as { agentId?: unknown }).agentId
      if (bodyAgent !== by) return reply.code(403).send({ error: `agent ${by} may not propose automations for ${String(bodyAgent)}` })
      if (!ctx.automationCreate) return reply.code(400).send({ error: 'automations are not available on this server' })
      // validated as the owner would create it (the owner is who will): the
      // same judge and the same words as POST /api/automations
      const prepared = ctx.automationCreate.prepare(undefined, input)
      if ('error' in prepared) return reply.code(prepared.code).send({ error: prepared.error })
      stored = input as Record<string, unknown>
      // (R6) judged against the proposer's projects: accepted as a request
      // (the owner may grant a bridge) but marked where it crosses — and
      // a crossing proposal is decided on its card, never by one tap
      crosses = automationCrossing(by, stored, registry)
      const trig = prepared.input.trigger
      if (trig.kind === 'watch' && trig.check.type === 'http' && (await publicUrlRefusal(trig.check.url, ctx.resolveHost)) !== null)
        crosses.push('trigger.check.url')
    } else if (kind === 'skill') {
      const name = (input as { name?: unknown }).name
      if (!ctx.agentState) return reply.code(400).send({ error: 'skills cannot be proposed on this server' })
      const rawFolder = (input as { folder?: unknown }).folder
      if (rawFolder !== undefined) {
        // a change to a skill one of ITS OWN project folders already has
        const folder = ownSkillFolder(registry.get(by), rawFolder)
        if (folder === null) return reply.code(403).send({ error: SKILL_FOLDER_ERROR })
        const change = readSkillChange(ctx.agentState.pathFor(by), name, folder)
        if (!change.ok) return reply.code(change.code).send({ error: change.error })
        stored = { name: name as string, folder }
        contentHash = change.contentHash
        baseHash = change.baseHash
      } else {
        const tree = readProposedSkill(ctx.agentState.pathFor(by), name)
        if (!tree.ok) return reply.code(tree.code).send({ error: tree.error })
        stored = { name: name as string }
        contentHash = tree.contentHash
      }
    } else {
      const m = missionProposalInput(input)
      if ('error' in m) return reply.code(400).send({ error: m.error })
      stored = m.input
    }
    const twin = proposals.pendingTwin(by, kind, inputHashOf(stored))
    if (twin) return reply.code(200).send({ proposal: twin })
    if (proposals.pendingCount(by) >= PROPOSALS_PENDING_MAX) return reply.code(429).send({ error: PENDING_MAX_ERROR(PROPOSALS_PENDING_MAX) })
    // `run`: the unattended turn's run, from the token the auth hook
    // classified — an attended turn (chat, console) has no run to audit
    const turn = req.turn
    const run = turn && turn.unattended ? runOfTurn(turn) : undefined
    // the conversation it is proposed in, from the same token
    const session = turn?.sessionId
    const proposal = proposals.add({
      by,
      kind,
      reason: r.reason,
      input: stored,
      ...(run !== undefined ? { run } : {}),
      ...(session !== undefined ? { session } : {}),
      ...(contentHash !== undefined ? { contentHash } : {}),
      ...(baseHash !== undefined ? { baseHash } : {}),
      ...(crosses.length > 0 ? { crosses } : {}),
    })
    // the owner trusts this agent (trustProposals, the owner's switch on its
    // page): accepted at once through the owner's own path — a passed `once`
    // runs now («Approve and run»), any other trigger is armed («Approve»).
    // A mission and a crossing are never one tap: they wait, as for anyone.
    if (registry.get(by)?.trustProposals === true && !reviewOnly(proposal)) {
      const done = await acceptOne(proposal, { run: kind === 'automation' && oncePassed(stored), decidedBy: 'trust' })
      // a webhook's secret is the owner's to see — never the agent's (as
      // routes/automations.ts shownTo)
      const { generatedSecret: _secret, ...said } = done.body
      const made = said.automation as { trigger?: { kind?: string; secret?: unknown } } | undefined
      if (made?.trigger?.kind === 'webhook') {
        const { secret: _s, ...trigger } = made.trigger
        said.automation = { ...made, trigger }
      }
      if (done.code < 300)
        return reply
          .code(201)
          .send({ ...said, proposal: proposals.get(proposal.id) ?? proposal, applied: 'the owner trusts your proposals — applied now, without waiting' })
      // an accept that could not happen leaves it pending, for the owner
    }
    nudge()
    return reply.code(201).send({ proposal })
  })

  // ---- read (owner) ------------------------------------------------------------
  // `conversation` (a session id): only what was proposed in that
  // conversation — any session of its thread — for its column
  app.get<{ Querystring: { conversation?: string } }>('/api/proposals', async (req, reply) => {
    const no = ownerOnly(req, 'read the proposals')
    if (no) return reply.code(403).send({ error: no })
    const conv = req.query.conversation
    const thread = (id: string): string => (ctx.threadIdOf ? ctx.threadIdOf(id) : id)
    const list =
      typeof conv === 'string' && conv !== '' ? proposals.list().filter((p) => p.session !== undefined && thread(p.session) === thread(conv)) : proposals.list()
    return { proposals: list.map((p) => proposalView(p, viewDeps)) }
  })

  // one file of a proposed skill (each file of the sheet is openable)
  app.get<{ Params: { id: string }; Querystring: { path?: string } }>('/api/proposals/:id/file', async (req, reply) => {
    const no = ownerOnly(req, 'read a proposed skill')
    if (no) return reply.code(403).send({ error: no })
    const p = PROPOSAL_ID.test(req.params.id) ? proposals.get(req.params.id) : null
    if (!p || p.kind !== 'skill' || !ctx.agentState) return reply.code(404).send({ error: 'proposal not found' })
    const rel = req.query.path
    if (typeof rel !== 'string' || rel === '') return reply.code(400).send({ error: 'path required' })
    if (typeof p.input.folder === 'string') {
      // a change: the new text and its diff against the project's copy
      const f = readChangeFile(ctx.agentState.pathFor(p.by), String(p.input.name), p.input.folder, rel)
      if (f === null) return reply.code(404).send({ error: 'no such file in the proposed skill' })
      return { path: rel, ...f }
    }
    const text = readProposedFile(ctx.agentState.pathFor(p.by), String(p.input.name), rel)
    if (text === null) return reply.code(404).send({ error: 'no such file in the proposed skill' })
    return { path: rel, text }
  })

  // ---- accept (owner) ----------------------------------------------------------
  app.post<{ Params: { id: string }; Body: unknown }>('/api/proposals/:id/accept', async (req, reply) => {
    const no = ownerOnly(req, 'accept a proposal')
    if (no) return reply.code(403).send({ error: no })
    if (!PROPOSAL_ID.test(req.params.id)) return reply.code(400).send({ error: 'invalid id' })
    const p = proposals.get(req.params.id)
    if (!p) return reply.code(404).send({ error: 'proposal not found' })
    if (p.state !== 'pending') return reply.code(409).send({ error: ALREADY_ERROR(p.state) })
    // the mission is the owner's text, reviewed in its editor (S6); a
    // crossing is a bridge the owner grants on its card (R6)
    if (p.kind === 'mission') return reply.code(409).send({ error: MISSION_REVIEW_ERROR })
    if (p.kind === 'automation' && (p.crosses?.length ?? 0) > 0) return reply.code(409).send({ error: CROSSING_REVIEW_ERROR })
    const body = (req.body ?? {}) as { inputHash?: unknown; run?: unknown; c?: unknown }
    // a request to move something to the trash: judged again from scratch
    // and moved by the trash door; trust never applies it (R5)
    if (p.kind === 'trash') {
      if (!ctx.trashDoor) return reply.code(409).send({ error: 'the trash door is not available on this server' })
      if (!proposals.inputIntact(p) || (typeof body.inputHash === 'string' && body.inputHash !== p.inputHash))
        return reply.code(409).send({ error: CHANGED_ERROR })
      const done = await ctx.trashDoor.accept(p, body)
      nudge()
      return reply.code(done.code).send(done.body)
    }
    // S1-r4: what is created is what was stamped — and, when the sheet sends
    // the hash it painted, what the owner read
    const seen = body.inputHash
    // a command is code on a clock (S5): accepted only by a card that
    // painted it whole, proved by the hash of what it painted
    if (p.kind === 'automation' && runsACommand(p.input) && typeof seen !== 'string') return reply.code(409).send({ error: COMMAND_REVIEW_ERROR })
    if (!proposals.inputIntact(p) || (typeof seen === 'string' && seen !== p.inputHash)) return reply.code(409).send({ error: CHANGED_ERROR })
    if (body.run !== undefined && typeof body.run !== 'boolean') return reply.code(400).send({ error: 'run must be true or false' })
    if (body.run === true && p.kind !== 'automation') return reply.code(400).send({ error: 'run: only an automation runs' })
    const done = await acceptOne(p, { run: body.run === true, decidedBy: 'owner' })
    return reply.code(done.code).send(done.body)
  })

  // ---- dismiss (owner, or the agent withdrawing its own) ----------------------
  app.post<{ Params: { id: string }; Body: unknown }>('/api/proposals/:id/dismiss', async (req, reply) => {
    if (!PROPOSAL_ID.test(req.params.id)) return reply.code(400).send({ error: 'invalid id' })
    const p = proposals.get(req.params.id)
    if (!p) return reply.code(404).send({ error: 'proposal not found' })
    if (req.agentId !== undefined && p.by !== req.agentId) return reply.code(403).send({ error: `agent ${req.agentId} may not dismiss ${p.by}'s proposal` })
    if (p.state !== 'pending') return reply.code(409).send({ error: ALREADY_ERROR(p.state) })
    // a trash request the door already moved (the settle did not happen):
    // settled `accepted` now (R5.8)
    if (p.kind === 'trash' && ctx.trashDoor) {
      const moved = ctx.trashDoor.settleIfMoved(p)
      if (moved) {
        nudge()
        return reply.code(moved.code).send(moved.body)
      }
    }
    const raw = (req.body as { reason?: unknown } | null)?.reason
    let reason: string | undefined
    if (raw !== undefined && raw !== null) {
      if (typeof raw !== 'string') return reply.code(400).send({ error: `reason must be up to ${PROPOSAL_DISMISS_REASON_MAX} characters` })
      reason = raw.replace(/\s+/g, ' ').trim()
      if (reason.length > PROPOSAL_DISMISS_REASON_MAX) return reply.code(400).send({ error: `reason must be up to ${PROPOSAL_DISMISS_REASON_MAX} characters` })
    }
    // the reason travels to the agent's next packet (decidedWords)
    const settled = proposals.settle(p.id, 'dismissed', req.agentId ?? 'owner', reason)
    if (!settled.ok)
      return reply
        .code(409)
        .send({ error: settled.why === 'held' ? 'an accept of it is running — try again' : ALREADY_ERROR(proposals.get(p.id)?.state ?? 'expired') })
    nudge()
    return { proposal: settled.proposal }
  })
}

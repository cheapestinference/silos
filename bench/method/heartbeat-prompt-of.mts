// heartbeat-prompt-of.mts — a heartbeat prompt exactly as the server
// composes it (heartbeat-packet.ts composePacket, heartbeat-prompt.ts
// heartbeatPrompt; Claude Code's heartbeat blocks), for a generic agent with
// one message and one failed automation since its last beat. Printed on
// stdout for the trigger probe (triggers.ts): the prompt follows the
// product's own source, never a copy the rig keeps. Runs under tsx (it
// imports server/src):
//
//   tsx bench/method/heartbeat-prompt-of.mts
//
// Reads nothing, writes nothing. No server, no engine, no network.
import { composePacket } from '../../server/src/heartbeat-packet.js'
import { heartbeatPrompt } from '../../server/src/heartbeat-prompt.js'

const now = Date.parse('2026-11-30T09:00:00Z')
const since = now - 7 * 86_400_000
const packet = composePacket({
  agentId: 'finance',
  since,
  now,
  messages: [
    {
      id: 'm1',
      from: 'builder',
      fromName: 'builder',
      text: 'The October supplier invoice is in inbox/ — can you file it before the monthly close?',
      at: now - 2 * 86_400_000,
    },
  ],
  failedRuns: [{ automationId: 'a1', runId: 'r7', name: 'Weekly receipts sweep', error: 'exit 1: receipts/2026-11 not found', at: now - 86_400_000 }],
  yours: [],
  waits: [],
  routed: [],
  decided: [],
  owner: [],
  lastListed: new Map(),
  considered: [],
})
process.stdout.write(
  `${heartbeatPrompt({
    kind: 'look',
    mission: {
      text: 'Keep the books current: invoices filed, receipts matched, the monthly close on time.',
      never: ['Pay anything.'],
      updatedAt: '2026-11-01T00:00:00Z',
    },
    blocks: { web: true, connectors: true, subagents: true },
    since: new Date(since).toISOString().replace('T', ' ').slice(0, 16),
    packetLines: packet.lines,
    consideredLines: [],
  })}\n`,
)

// A stand-in agent that speaks the Agent Client Protocol over stdio, for
// server/test/acp.test.ts. Driven by env: ACP_REC (a folder it writes what
// it received and what the client answered), ACP_AUTH=1 (session/new asks
// for a login), ACP_NOLOAD=1 (session/load fails), ACP_TARGET (a path it
// asks permission for and then asks the client to write), ACP_OPAQUE=<kind>
// (it asks permission for a call of that kind that names no path and no
// command).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
const rec = (name, v) => { if (process.env.ACP_REC) writeFileSync(join(process.env.ACP_REC, name), JSON.stringify(v)) }
let buf = '', nextId = 1000
const waiting = new Map()
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n')
const ask = (method, params) => new Promise((resolve) => { const id = nextId++; waiting.set(id, resolve); send({ id, method, params }) })
const update = (sessionId, u) => send({ method: 'session/update', params: { sessionId, update: u } })
let cancel = null
async function prompt(id, p) {
  rec('prompt.json', p.prompt)
  const s = p.sessionId
  const text = p.prompt.at(-1).text
  if (text.includes('HANG')) { cancel = () => send({ id, result: { stopReason: 'cancelled' } }); return }
  if (text.includes('REFUSE')) { send({ id, result: { stopReason: 'refusal' } }); return }
  update(s, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'hm' } })
  if (process.env.ACP_OPAQUE) {
    const perm = await ask('session/request_permission', { sessionId: s, toolCall: { toolCallId: 'c0', kind: process.env.ACP_OPAQUE, rawInput: {} }, options: [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' }, { optionId: 'no', name: 'Reject', kind: 'reject_once' }] })
    rec('permission.json', perm)
  }
  const target = process.env.ACP_TARGET
  if (target) {
    update(s, { sessionUpdate: 'tool_call', toolCallId: 'c1', title: 'Write file', kind: 'edit', status: 'pending', rawInput: { path: target }, locations: [{ path: target }] })
    const perm = await ask('session/request_permission', { sessionId: s, toolCall: { toolCallId: 'c1', kind: 'edit', rawInput: { path: target }, locations: [{ path: target }] }, options: [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' }, { optionId: 'no', name: 'Reject', kind: 'reject_once' }] })
    rec('permission.json', perm)
    const wrote = await ask('fs/write_text_file', { sessionId: s, path: target, content: 'written by the agent\n' })
    rec('write.json', wrote)
    update(s, { sessionUpdate: 'tool_call_update', toolCallId: 'c1', status: wrote.error ? 'failed' : 'completed', content: [{ type: 'content', content: { type: 'text', text: wrote.error ? wrote.error.message : 'ok' } }] })
  }
  update(s, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Hello ' } })
  update(s, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'there' } })
  send({ id, result: { stopReason: 'end_turn' } })
}
process.stdin.on('data', (d) => {
  buf += d
  let i
  while ((i = buf.indexOf('\n')) >= 0) {
    const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1)
    if (m.method === undefined) { waiting.get(m.id)?.(m); waiting.delete(m.id); continue }
    if (m.method === 'initialize') send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true }, authMethods: [{ id: 'login', name: 'Login', description: 'Run `agent login` in a terminal' }] } })
    else if (m.method === 'session/new') {
      rec('env.json', { SILOS_TURN: process.env.SILOS_TURN ?? null, SILOS_SESSION_ID: process.env.SILOS_SESSION_ID ?? null })
      if (process.env.ACP_AUTH) send({ id: m.id, error: { code: -32000, message: 'Authentication required' } })
      else send({ id: m.id, result: { sessionId: 'agent-session-1' } })
    } else if (m.method === 'session/load') {
      rec('load.json', m.params)
      if (process.env.ACP_NOLOAD) { send({ id: m.id, error: { code: -32002, message: 'no such session' } }); continue }
      update(m.params.sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'REPLAYED HISTORY' } })
      send({ id: m.id, result: null })
    } else if (m.method === 'session/prompt') void prompt(m.id, m.params)
    else if (m.method === 'session/cancel') cancel?.()
  }
})

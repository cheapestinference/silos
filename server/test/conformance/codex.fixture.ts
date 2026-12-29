// Codex's conformance fixture: a CodexReader over a throwaway sessions tree with
// one rollout file, joined to a SessionIndex behind an empty Claude reader,
// the way compose.ts joins every non-fallback reader.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { codex } from '../../src/harnesses/codex/index.js'
import { CodexReader } from '../../src/harnesses/codex/reader.js'
import { ClaudeReader } from '../../src/harnesses/claude-code/reader.js'
import { SessionIndex } from '../../src/session-index.js'
import { onCleanup, type ConformanceFixture, type ReaderUnderTest } from './contract.js'

/** One Codex rollout file (codex-cli 0.180.0) as its lines. */
export function codexRolloutLines(id: string, cwd: string): string {
  const at = '2026-11-03T10:00:00.000Z'
  const ev = (payload: Record<string, unknown>): Record<string, unknown> => ({ timestamp: at, type: 'event_msg', payload })
  return (
    [
      { timestamp: at, type: 'session_meta', payload: { id, session_id: id, timestamp: at, cwd, source: 'exec', model_provider: 'example' } },
      ev({ type: 'task_started', turn_id: 't1' }),
      { timestamp: at, type: 'turn_context', payload: { turn_id: 't1', cwd, model: 'model-1' } },
      ev({ type: 'item_completed', item: { type: 'UserMessage', id: 'u1', content: [{ type: 'text', text: 'hello' }] } }),
      { timestamp: at, type: 'token_usage_record', payload: { model: 'model-1', usage: { input_tokens: 10, cached_input_tokens: 0, output_tokens: 2 } } },
      ev({ type: 'item_completed', item: { type: 'AgentMessage', id: 'm1', content: [{ type: 'Text', text: 'hi' }] } }),
      ev({ type: 'task_complete', turn_id: 't1', last_agent_message: 'hi' }),
    ]
      .map((l) => JSON.stringify(l))
      .join('\n') + '\n'
  )
}

async function codexReader(): Promise<ReaderUnderTest> {
  const base = mkdtempSync(join(tmpdir(), 'conf-codex-'))
  const sessions = join(base, 'sessions', '2026', '11', '03')
  mkdirSync(sessions, { recursive: true })
  writeFileSync(join(sessions, 'rollout-2026-11-03T10-00-00-conf1.jsonl'), codexRolloutLines('conf1', '/home/user/proj'))
  const reader = new CodexReader({ sessionsDir: join(base, 'sessions'), dataDir: join(base, 'data') })
  const emptyRoot = join(base, 'projects')
  mkdirSync(emptyRoot)
  const index = new SessionIndex(new ClaudeReader(emptyRoot, join(base, 'cache.json')))
  index.addReader(reader)
  await index.init()
  onCleanup(() => {
    index.stopHeartbeat()
    reader.stop()
    rmSync(base, { recursive: true, force: true })
  })
  return {
    harness: 'codex',
    ownsId: (x) => reader.ownsId(x),
    index,
    list: () => reader.list(),
    victim: { folder: '-home-user-proj', id: 'codex_conf1' },
    reader,
    unknown: { folder: '-home-user-proj', id: 'codex_never_seen' },
  }
}

export const fixture: ConformanceFixture = {
  harness: codex,
  provider: { id: 'prov', kind: 'harness-native', label: 'Conf', harness: 'codex', providerId: 'example' },
  sampleId: 'codex_x',
  resumeId: 'codex_x',
  reader: codexReader,
  fileBacked: false,
  // an id it never knew: remove() says so, the index stays silent
  unknownRemove: false,
}
